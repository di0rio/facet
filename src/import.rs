//! Brings conversations the user had in the CLIs themselves (Claude Code, Codex) into Facet's
//! history. Only local files are read, never written. Each one becomes a Código conversation in
//! its original folder that keeps the CLI's own session id, so the next message resumes it there
//! (`claude --resume`, ACP `session/load`) instead of replaying a transcript.

use std::collections::HashSet;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, State};

use crate::store::{self, Store};

/// One session found in a CLI's files, for the picker.
#[derive(Serialize, Clone)]
pub struct Candidate {
    agent: &'static str,
    session: String,
    title: String,
    cwd: Option<String>,
    /// Last change of the session's file, in ms.
    updated: i64,
    imported: bool,
}

/// A whole session, ready for the history.
pub struct Parsed {
    pub agent: &'static str,
    pub session: String,
    pub title: String,
    pub cwd: Option<String>,
    pub created: i64,
    pub updated: i64,
    /// (is_user, text, ms)
    pub messages: Vec<(bool, String, i64)>,
}

fn claude_root() -> Option<PathBuf> {
    std::env::var_os("CLAUDE_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| crate::agents::home().map(|h| h.join(".claude")))
        .map(|d| d.join("projects"))
}

fn jsonl_under(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        if p.is_dir() && depth > 0 {
            jsonl_under(&p, depth - 1, out);
        } else if p.extension().is_some_and(|x| x == "jsonl") {
            out.push(p);
        }
    }
}

fn mtime(p: &Path) -> i64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// `2026-11-30T14:47:53.123Z` to ms since the epoch (UTC). Anything else is `None`.
fn iso_ms(s: &str) -> Option<i64> {
    let num = |r: std::ops::Range<usize>| s.get(r)?.parse::<i64>().ok();
    let (y, m, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
    let (hh, mm, ss) = (num(11..13)?, num(14..16)?, num(17..19)?);
    let frac = s
        .get(19..)
        .and_then(|r| r.strip_prefix('.'))
        .map(|r| {
            r.chars()
                .take_while(char::is_ascii_digit)
                .collect::<String>()
        })
        .and_then(|f| format!("{f:0<3}").get(..3)?.parse::<i64>().ok())
        .unwrap_or(0);
    // Days from civil (Howard Hinnant's algorithm).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 86_400 + hh * 3600 + mm * 60 + ss) * 1000) + frac)
}

/// Removes `<tag ...>` and `</tag>` around text the user pasted, keeping what is inside.
fn unwrap_tag(text: &str, tag: &str) -> String {
    let mut out = text.to_owned();
    for open in [format!("<{tag}"), format!("</{tag}")] {
        while let Some(i) = out.find(&open) {
            let Some(len) = out[i..].find('>') else { break };
            out.replace_range(i..=i + len, "");
        }
    }
    out
}

/// Text the user really typed: CLI wrappers (command echoes, injected instructions, reminders)
/// start with `<` and are left out. Pasted text arrives wrapped in a tag and is kept.
fn typed(text: &str) -> Option<String> {
    let unwrapped = unwrap_tag(text, "pasted_content");
    let t = unwrapped.trim();
    (!t.is_empty() && !t.starts_with('<') && !t.starts_with("# AGENTS.md")).then(|| t.to_owned())
}

fn texts(content: &Value, kinds: &[&str]) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter(|p| p["type"].as_str().is_some_and(|k| kinds.contains(&k)))
            .filter_map(|p| p["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n\n"),
        _ => String::new(),
    }
}

/// What the user typed in a message: each part is filtered on its own, since the CLIs put
/// their injected instructions in extra parts of the same message.
fn typed_parts(content: &Value, kind: &str) -> Option<String> {
    let kept: Vec<String> = match content {
        Value::String(s) => typed(s).into_iter().collect(),
        Value::Array(parts) => parts
            .iter()
            .filter(|p| p["type"] == kind)
            .filter_map(|p| typed(p["text"].as_str()?))
            .collect(),
        _ => Vec::new(),
    };
    (!kept.is_empty()).then(|| kept.join("\n\n"))
}

/// One line of a Claude Code session: (is_user, text) for a message worth keeping.
pub(crate) fn claude_line(v: &Value) -> Option<(bool, String)> {
    if v["isSidechain"].as_bool() == Some(true) || v["isMeta"].as_bool() == Some(true) {
        return None;
    }
    match v["type"].as_str()? {
        "user" => typed_parts(&v["message"]["content"], "text").map(|t| (true, t)),
        // A message sent while the agent was still working is kept as a queued command.
        "attachment" if v["attachment"]["type"] == "queued_command" => {
            typed_parts(&v["attachment"]["prompt"], "text").map(|t| (true, t))
        }
        "assistant" => {
            let t = texts(&v["message"]["content"], &["text"]);
            (!t.trim().is_empty()).then(|| (false, t.trim().to_owned()))
        }
        _ => None,
    }
}

/// One line of a Codex rollout: (is_user, text).
fn codex_line(v: &Value) -> Option<(bool, String)> {
    let p = &v["payload"];
    if v["type"].as_str()? != "response_item" || p["type"].as_str()? != "message" {
        return None;
    }
    match p["role"].as_str()? {
        "user" => typed_parts(&p["content"], "input_text").map(|t| (true, t)),
        "assistant" => {
            let t = texts(&p["content"], &["output_text"]);
            (!t.trim().is_empty()).then(|| (false, t.trim().to_owned()))
        }
        _ => None,
    }
}

/// Reads a session file. With `full == false` it stops at the first typed message, which is all
/// the picker needs (Claude Code alone can have gigabytes of sessions).
fn parse(agent: &'static str, path: &Path, full: bool) -> Option<Parsed> {
    let file = fs::File::open(path).ok()?;
    let folder = path.parent().and_then(Path::file_name);
    let mut session = None;
    let mut cwd = None;
    // Claude's cwd changes inside a session: the Claude desktop app starts it in a scratch
    // folder it deletes later, and `cd` moves it. The folder the file sits in names where the
    // session was launched, which is also where `claude --resume` looks for it.
    let mut launch = agent != "claude";
    let mut summary = None;
    let mut messages: Vec<(bool, String, i64)> = Vec::new();
    let updated = mtime(path);
    for line in BufReader::new(file).lines() {
        let Ok(line) = line else { break };
        let Ok(v) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let at = v["timestamp"].as_str().and_then(iso_ms).unwrap_or(updated);
        let msg = if agent == "claude" {
            if session.is_none() {
                session = v["sessionId"].as_str().map(str::to_owned);
            }
            if let Some(c) = v["cwd"].as_str().filter(|_| !launch) {
                launch = folder.is_some_and(|f| *f == *project_folder(c));
                if launch || cwd.is_none() {
                    cwd = Some(c.to_owned());
                }
            }
            if v["type"] == "summary" {
                summary = v["summary"].as_str().map(str::to_owned);
            }
            claude_line(&v)
        } else {
            if v["type"] == "session_meta" {
                session = v["payload"]["id"].as_str().map(str::to_owned);
                cwd = v["payload"]["cwd"].as_str().map(str::to_owned);
            }
            codex_line(&v)
        };
        let Some((user, text)) = msg else { continue };
        // Claude writes one line per content block: a reply split by tool calls is one message.
        match messages.last_mut() {
            Some((false, prev, _)) if !user => {
                prev.push_str("\n\n");
                prev.push_str(&text);
            }
            _ => messages.push((user, text, at)),
        }
        if !full && launch && messages.iter().any(|m| m.0) && session.is_some() {
            break;
        }
    }
    let first = messages.iter().find(|m| m.0)?;
    Some(Parsed {
        agent,
        session: session?,
        title: store::make_title(summary.as_deref().unwrap_or(&first.1)),
        created: messages.first().map_or(updated, |m| m.2),
        cwd,
        updated,
        messages,
    })
}

/// The folder name Claude Code files a session under: its launch directory with every
/// character but ASCII letters and digits turned into `-`.
pub(crate) fn project_folder(cwd: &str) -> String {
    cwd.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

fn files(agent: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    match agent {
        "claude" => {
            if let Some(root) = claude_root() {
                jsonl_under(&root, 1, &mut out);
            }
        }
        "codex" => {
            if let Some(root) = crate::usage::codex_home() {
                jsonl_under(&root.join("sessions"), 3, &mut out);
            }
        }
        _ => {}
    }
    out
}

const fn agent_id(agent: &str) -> Option<&'static str> {
    match agent.as_bytes() {
        b"claude" => Some("claude"),
        b"codex" => Some("codex"),
        _ => None,
    }
}

/// Facet's own Chat sessions run in `<app data>/chat`; they are already in the history.
fn is_facet_chat(cwd: Option<&str>) -> bool {
    cwd.is_some_and(|c| {
        Path::new(c).ends_with("chat")
            && Path::new(c)
                .parent()
                .and_then(Path::file_name)
                .is_some_and(|n| n.to_string_lossy().contains("facet"))
    })
}

/// The sessions of `agent` found on this machine, newest first.
#[tauri::command]
pub async fn import_list(store: State<'_, Store>, agent: String) -> Result<Vec<Candidate>, String> {
    let agent = agent_id(&agent).ok_or("this agent can't be imported yet")?;
    let known = store.agent_sessions(agent);
    let mut found = tokio::task::spawn_blocking(move || {
        files(agent)
            .iter()
            .filter_map(|f| parse(agent, f, false))
            .filter(|p| !is_facet_chat(p.cwd.as_deref()))
            .map(|p| Candidate {
                agent,
                imported: false,
                session: p.session,
                title: p.title,
                cwd: p.cwd,
                updated: p.updated,
            })
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| e.to_string())?;
    let mut seen = HashSet::new();
    found.retain(|c| seen.insert(c.session.clone()));
    for c in &mut found {
        c.imported = known.contains(&c.session);
    }
    found.sort_by_key(|c| std::cmp::Reverse(c.updated));
    Ok(found)
}

/// Imports the chosen sessions; ones already in the history are skipped. Returns how many.
#[tauri::command]
pub async fn import_run(
    app: AppHandle,
    store: State<'_, Store>,
    agent: String,
    sessions: Vec<String>,
) -> Result<usize, String> {
    let agent = agent_id(&agent).ok_or("this agent can't be imported yet")?;
    let wanted: HashSet<String> = sessions.into_iter().collect();
    let parsed = tokio::task::spawn_blocking(move || {
        files(agent)
            .iter()
            .filter_map(|f| {
                parse(agent, f, false)
                    .filter(|p| wanted.contains(&p.session))
                    .map(|_| f.clone())
            })
            .filter_map(|f| parse(agent, &f, true))
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| e.to_string())?;
    let known = store.agent_sessions(agent);
    let mut n = 0;
    for p in parsed.iter().filter(|p| !known.contains(&p.session)) {
        store.import_conv(p).map_err(|e| e.to_string())?;
        n += 1;
    }
    store::changed(&app);
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_dates_become_epoch_ms() {
        assert_eq!(iso_ms("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(iso_ms("2000-03-01T00:00:01.5Z"), Some(951_868_801_500));
        assert_eq!(iso_ms("nope"), None);
    }

    #[test]
    fn claude_sessions_keep_typed_text_and_join_reply_blocks() {
        let dir = std::env::temp_dir().join(format!("facet-import-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("s.jsonl");
        fs::write(
            &f,
            [
                r#"{"type":"user","sessionId":"abc","cwd":"/p","timestamp":"2026-01-01T00:00:00Z","message":{"content":"<command-name>/clear</command-name>"}}"#,
                r#"{"type":"user","sessionId":"abc","cwd":"/p","timestamp":"2026-01-01T00:00:01Z","message":{"content":"fix the bug"}}"#,
                r#"{"type":"assistant","sessionId":"abc","message":{"content":[{"type":"text","text":"Looking."},{"type":"tool_use","name":"Read"}]}}"#,
                r#"{"type":"user","sessionId":"abc","message":{"content":[{"type":"tool_result","content":"..."}]}}"#,
                r#"{"type":"assistant","sessionId":"abc","message":{"content":[{"type":"text","text":"Fixed."}]}}"#,
                r#"{"type":"assistant","isSidechain":true,"sessionId":"abc","message":{"content":[{"type":"text","text":"sub"}]}}"#,
            ]
            .join("\n"),
        )
        .unwrap();
        let p = parse("claude", &f, true).unwrap();
        assert_eq!(p.session, "abc");
        assert_eq!(p.cwd.as_deref(), Some("/p"));
        assert_eq!(p.title, "fix the bug");
        let msgs: Vec<_> = p.messages.iter().map(|m| (m.0, m.1.as_str())).collect();
        assert_eq!(msgs, [(true, "fix the bug"), (false, "Looking.\n\nFixed.")]);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn codex_rollouts_drop_injected_parts() {
        let dir = std::env::temp_dir().join(format!("facet-import-cx-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("rollout.jsonl");
        fs::write(
            &f,
            [
                r##"{"type":"session_meta","payload":{"id":"019a","cwd":"/repo"}}"##,
                r##"{"type":"response_item","payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"You are Codex"}]}}"##,
                r##"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions"},{"type":"input_text","text":"<environment_context>x</environment_context>"}]}}"##,
                r##"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"# AGENTS.md instructions"},{"type":"input_text","text":"add a test"}]}}"##,
                r##"{"type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Done."}]}}"##,
            ]
            .join("\n"),
        )
        .unwrap();
        let p = parse("codex", &f, true).unwrap();
        assert_eq!(
            (p.session.as_str(), p.cwd.as_deref()),
            ("019a", Some("/repo"))
        );
        let msgs: Vec<_> = p.messages.iter().map(|m| (m.0, m.1.as_str())).collect();
        assert_eq!(msgs, [(true, "add a test"), (false, "Done.")]);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn pasted_and_queued_messages_are_kept() {
        let pasted = serde_json::json!({"type":"user","message":{"content":"  <pasted_content id=\"a1\">\nLuan: oi\n</pasted_content id=\"a1\">\n\n /tmp/x"}});
        assert_eq!(
            claude_line(&pasted),
            Some((true, "Luan: oi\n\n\n /tmp/x".to_owned()))
        );
        let queued = serde_json::json!({"type":"attachment","attachment":{"type":"queued_command","prompt":[{"type":"text","text":"e o mac?"}]}});
        assert_eq!(claude_line(&queued), Some((true, "e o mac?".to_owned())));
        let reminder = serde_json::json!({"type":"user","message":{"content":"<task-notification>done</task-notification>"}});
        assert_eq!(claude_line(&reminder), None);
    }

    #[test]
    fn claude_session_takes_its_launch_folder() {
        let dir = std::env::temp_dir().join(format!("facet-import-cwd-{}", std::process::id()));
        let home = dir.join("-p-app");
        fs::create_dir_all(&home).unwrap();
        let f = home.join("s.jsonl");
        // As the Claude desktop app writes it: a scratch folder first, the project after.
        fs::write(
            &f,
            [
                r#"{"type":"user","sessionId":"abc","cwd":"/tmp/scratch-1","message":{"content":"oi"}}"#,
                r#"{"type":"assistant","sessionId":"abc","cwd":"/p/app","message":{"content":[{"type":"text","text":"ok"}]}}"#,
                r#"{"type":"user","sessionId":"abc","cwd":"/p/app/sub","message":{"content":"e agora"}}"#,
            ]
            .join("\n"),
        )
        .unwrap();
        for full in [false, true] {
            let p = parse("claude", &f, full).unwrap();
            assert_eq!(p.cwd.as_deref(), Some("/p/app"));
        }
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn project_folder_matches_claude_naming() {
        assert_eq!(project_folder("/home/u/.config/a_b"), "-home-u--config-a-b");
    }

    #[test]
    fn facet_chat_folder_is_recognised() {
        assert!(is_facet_chat(Some(
            "/home/u/.local/share/app.facet.desktop/chat"
        )));
        assert!(!is_facet_chat(Some("/home/u/projects/chat")));
    }
}
