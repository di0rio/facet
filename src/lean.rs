//! "Código enxuto": Claude's Código mode without the user's whole Claude Code setup (plugins,
//! hooks, every MCP server, skill listings), which otherwise rides in the prompt of every turn.
//! What is useful is brought back on purpose: the user's subagents and global instructions
//! (read here; only `roles.rs` writes an agent, when the user saves one), the `env` of their
//! settings, and the MCP servers the user ticked.
//! Everything is read from `~/.claude` (MCP servers from the account's own state) and written
//! as files in Facet's own folder.

use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

use crate::roles::Role;

/// Where the user's own setup lives (instructions, agents, settings): always `~/.claude`. An
/// extra account's folder only holds that account's login and sessions, so reading from it left
/// the agent without the user's CLAUDE.md, agents and settings.
fn user_dir() -> Option<PathBuf> {
    crate::agents::home().map(|h| h.join(".claude"))
}

/// The `env` block of the user's `settings.json`, which `--setting-sources project` skips. It
/// holds choices that change the cost, like `CLAUDE_CODE_SUBAGENT_MODEL` and
/// `MAX_MCP_OUTPUT_TOKENS`, and the terminal applies it to every session.
pub fn env() -> Vec<(String, String)> {
    user_dir()
        .and_then(|d| std::fs::read_to_string(d.join("settings.json")).ok())
        .map(|t| settings_env(&t))
        .unwrap_or_default()
}

fn settings_env(text: &str) -> Vec<(String, String)> {
    let Ok(v) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    v["env"]
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(k, v)| {
            let v = match v {
                Value::String(s) => s.clone(),
                Value::Number(_) | Value::Bool(_) => v.to_string(),
                _ => return None,
            };
            Some((k.clone(), v))
        })
        .collect()
}

/// Claude keeps its user-scope state (MCP servers) inside the config dir for an extra account,
/// and in `~/.claude.json` for the default one.
fn state_file(home: Option<&Path>) -> Option<PathBuf> {
    match home {
        Some(h) => Some(h.join(".claude.json")),
        None => crate::agents::home().map(|h| h.join(".claude.json")),
    }
}

/// The user-scope MCP servers by name.
fn mcp_servers(home: Option<&Path>) -> Map<String, Value> {
    state_file(home)
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("mcpServers").and_then(Value::as_object).cloned())
        .unwrap_or_default()
}

pub fn mcp_names(home: Option<&Path>) -> Vec<String> {
    let mut v: Vec<String> = mcp_servers(home).keys().cloned().collect();
    v.sort();
    v
}

/// Splits `---` frontmatter from the body. Understands flat `key: value` lines, and a value that
/// goes on in the indented lines below: a `-` list (joined with commas) or a `>`/`|` text.
pub(crate) fn frontmatter(text: &str) -> (Vec<(String, String)>, String) {
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let Some(rest) = text.strip_prefix("---\n") else {
        return (Vec::new(), text);
    };
    let Some((head, body)) = rest.split_once("\n---") else {
        return (Vec::new(), text);
    };
    // As in YAML, a comment ends a value that is not quoted.
    let bare = |v: &str| {
        let v = v.trim();
        let cut = if v.starts_with(['"', '\'']) {
            v
        } else {
            v.split(" #").next().unwrap_or(v)
        };
        cut.trim_end().to_owned()
    };
    let mut pairs: Vec<(String, String)> = Vec::new();
    let mut block = false; // inside a `>` or `|` text, where a `#` is only a `#`
    for l in head.lines() {
        let item = l.trim_start().strip_prefix("- ").filter(|_| !block);
        if item.is_some() || l.starts_with([' ', '\t']) {
            if let Some((_, v)) = pairs.last_mut() {
                if !v.is_empty() {
                    v.push_str(if item.is_some() { ", " } else { " " });
                }
                match item {
                    Some(i) => v.push_str(&unquote(&bare(i))),
                    None if block => v.push_str(l.trim()),
                    None => v.push_str(&bare(l)),
                }
            }
        } else if let Some((k, v)) = l.split_once(':') {
            block = matches!(v.trim(), ">" | ">-" | "|" | "|-");
            let v = if block { String::new() } else { bare(v) };
            pairs.push((k.trim().to_owned(), v));
        }
    }
    for (_, v) in &mut pairs {
        *v = unquote(v);
    }
    (pairs, body.trim().to_owned())
}

/// A YAML value without the pair of quotes around all of it; quotes inside it are its own.
fn unquote(v: &str) -> String {
    // How Facet writes its own (roles.rs), what is escaped included.
    if let Ok(s) = serde_json::from_str::<String>(v) {
        return s;
    }
    for q in ['"', '\''] {
        if let Some(rest) = v.strip_prefix(q)
            && let Some((inner, after)) = rest.rsplit_once(q)
            && (after.is_empty() || after.starts_with(" #"))
        {
            return if q == '"' {
                inner.to_owned()
            } else {
                inner.replace("''", "'")
            };
        }
    }
    v.to_owned()
}

/// The names in a `tools:` value: `Read, Grep`, also written `[Read, Grep]`. A comma inside
/// brackets is part of the name: `Agent(worker, researcher)`.
pub(crate) fn names(v: &str) -> Vec<String> {
    let mut depth = 0;
    v.trim_matches(['[', ']'])
        .split(|c| {
            depth += i32::from(c == '(') - i32::from(c == ')');
            c == ',' && depth <= 0
        })
        .map(|s| s.trim().trim_matches(['"', '\'']).to_owned())
        .filter(|s| !s.is_empty())
        .collect()
}

fn md_files(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "md"))
        .collect();
    files.sort();
    files
}

/// `--agents` JSON for every `agents/*.md` of the home.
fn agents(dir: &Path) -> Map<String, Value> {
    let mut out = Map::new();
    for f in md_files(&dir.join("agents")) {
        let Ok(text) = std::fs::read_to_string(&f) else {
            continue;
        };
        let (meta, body) = frontmatter(&text);
        let get = |k: &str| meta.iter().find(|(m, _)| m == k).map(|(_, v)| v.as_str());
        let name = get("name")
            .map(str::to_owned)
            .or_else(|| f.file_stem().map(|s| s.to_string_lossy().into_owned()));
        let Some(name) = name else {
            continue;
        };
        let mut a = json!({ "description": get("description").unwrap_or(&name), "prompt": body });
        if let Some(t) = get("tools") {
            a["tools"] = json!(names(t));
        }
        if let Some(m) = get("model") {
            a["model"] = json!(m);
        }
        out.insert(name, a);
    }
    out
}

/// Writes the `--agents` file: the user's subagents when they are wanted, and the role the
/// conversation runs as. `None` when there is nothing to list, or it could not be written.
pub fn agents_file(out: &Path, subagents: bool, role: Option<&Role>) -> Option<String> {
    let mut all = match user_dir() {
        Some(d) if subagents => agents(&d),
        _ => Map::new(),
    };
    if let Some(r) = role {
        all.insert(r.name.clone(), r.definition());
    }
    if all.is_empty() {
        return None;
    }
    std::fs::create_dir_all(out).ok()?;
    let f = out.join("agents.json");
    std::fs::write(&f, Value::Object(all).to_string()).ok()?;
    Some(f.to_string_lossy().into_owned())
}

/// The user's global instructions (see `instructions`), for Chat's "Web e instruções".
pub fn user_instructions() -> String {
    user_dir().as_deref().map(instructions).unwrap_or_default()
}

/// The user's global `CLAUDE.md` and `rules/*.md`: `--setting-sources project` no longer loads
/// them, and they are what the user wants the agent to follow everywhere.
fn instructions(dir: &Path) -> String {
    let mut parts = Vec::new();
    if let Ok(t) = std::fs::read_to_string(dir.join("CLAUDE.md")) {
        parts.push(t.trim().to_owned());
    }
    for r in md_files(&dir.join("rules")) {
        if let Ok(t) = std::fs::read_to_string(r) {
            parts.push(t.trim().to_owned());
        }
    }
    parts.retain(|p| !p.is_empty());
    parts.join("\n\n")
}

/// The built-in tools Código enxuto keeps. The default set (27 in 2.1.334: cron, worktrees,
/// remote triggers, notifications...) is never used by Facet's UI, yet every request sends their
/// definitions again: a plain "oi" measured 19.9k tokens of context with it, 12k with this one.
/// There is no Glob or Grep to keep: since 2.1.33x search goes through Bash. `Agent` (listed as
/// `Task` in `init`) only when the user wants subagents, since each one starts from zero (41k to
/// 66k tokens written to the cache); `ToolSearch` loads the deferred tools of the picked MCPs.
fn tools(subagents: bool, mcp: bool) -> String {
    let mut t = vec!["Bash", "Read", "Edit", "Write", "WebSearch", "WebFetch"];
    if subagents {
        t.push("Agent");
    }
    if mcp {
        t.push("ToolSearch");
    }
    t.join(",")
}

/// The extra `claude` arguments of one conversation. Files go to `out` (Facet's folder), and
/// their content depends only on the user's setup, never on the turn, so the prompt prefix
/// stays the same for every respawn.
pub fn args(
    out: &Path,
    home: Option<&Path>,
    mcps: &[String],
    subagents: bool,
    terse: Option<&str>,
) -> Vec<String> {
    // Without --disable-slash-commands every skill in ~/.claude/skills is listed in each turn
    // (measured: 3.3k tokens), and one that says "use before any reply" gets called on a plain
    // "oi". Skills the user attaches still work: Facet sends their text itself (skills.rs).
    let mut a: Vec<String> = [
        "--strict-mcp-config",
        // `local` is the project's `.claude/settings.local.json`: its allow rules spare the auto
        // mode's classifier a call per command, as in the terminal.
        "--setting-sources",
        "project,local",
        "--disable-slash-commands",
        // The folder, git status and other per-session lines move from the system prompt to
        // the first message, so conversations in other folders share the cached prefix within
        // the hour. Measured on a new conversation in a second folder: 6.2k tokens read from
        // cache instead of 4.5k, 2.2k written instead of 4.1k. Same text, other place.
        "--exclude-dynamic-system-prompt-sections",
    ]
    .map(String::from)
    .into();
    if std::fs::create_dir_all(out).is_err() {
        return a;
    }
    let put = |name: &str, content: &str| -> Option<String> {
        let f = out.join(name);
        std::fs::write(&f, content).ok()?;
        Some(f.to_string_lossy().into_owned())
    };
    let chosen: Map<String, Value> = mcp_servers(home)
        .into_iter()
        .filter(|(k, _)| mcps.contains(k))
        .collect();
    if !chosen.is_empty()
        && let Some(f) = put("mcp.json", &json!({ "mcpServers": chosen }).to_string())
    {
        a.extend(["--mcp-config".into(), f]);
    }
    // MCP tools are not affected by `--tools`: the picked servers keep all of theirs.
    a.extend(["--tools".into(), tools(subagents, !chosen.is_empty())]);
    let mut text = user_dir().as_deref().map(instructions).unwrap_or_default();
    if let Some(t) = terse {
        if !text.is_empty() {
            text.push_str("\n\n");
        }
        text.push_str(t);
    }
    if !text.is_empty()
        && let Some(f) = put("instructions.md", &text)
    {
        a.extend(["--append-system-prompt-file".into(), f]);
    }
    a
}

#[tauri::command]
pub fn lean_mcps(accounts: tauri::State<'_, crate::accounts::Accounts>) -> Vec<String> {
    let home = accounts.dir("claude", None);
    mcp_names(home.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tools_add_agent_and_search_only_when_needed() {
        assert_eq!(
            tools(false, false),
            "Bash,Read,Edit,Write,WebSearch,WebFetch"
        );
        assert_eq!(
            tools(true, true),
            "Bash,Read,Edit,Write,WebSearch,WebFetch,Agent,ToolSearch"
        );
    }

    #[test]
    fn settings_env_keeps_scalars_as_text() {
        let e = settings_env(
            r#"{ "model": "opus", "env": { "A": "sonnet", "B": 10000, "C": true, "D": {} } }"#,
        );
        let want = [("A", "sonnet"), ("B", "10000"), ("C", "true")]
            .map(|(k, v)| (k.to_owned(), v.to_owned()));
        assert_eq!(e, want);
        assert!(settings_env("not json").is_empty());
        assert!(settings_env(r#"{ "model": "opus" }"#).is_empty());
    }

    #[test]
    fn frontmatter_keeps_the_quotes_that_belong_to_the_text() {
        let (p, _) = frontmatter(
            "---\na: Use when they say \"ship\"\nb: 'it''s # fine'\nc: \"x\" # note\nd: |\n  one # two\n\n  - three\ne: \"long\n  text\"\n---\nB",
        );
        let v: Vec<_> = p.iter().map(|(_, v)| v.as_str()).collect();
        assert_eq!(
            v,
            [
                "Use when they say \"ship\"",
                "it's # fine",
                "x",
                "one # two - three",
                "long text"
            ]
        );
    }

    #[test]
    fn agents_come_from_frontmatter_and_body() {
        let d = std::env::temp_dir().join(format!("facet-lean-{}", std::process::id()));
        std::fs::create_dir_all(d.join("agents")).unwrap();
        std::fs::write(
            d.join("agents/coder.md"),
            "---\r\nname: coder\r\ndescription: Writes code\r\ntools: Read, Edit\r\nmodel: sonnet\r\n---\r\n\r\nBe brief.\r\n",
        )
        .unwrap();
        std::fs::write(d.join("CLAUDE.md"), "global rule").unwrap();
        let a = agents(&d);
        assert_eq!(a["coder"]["description"], "Writes code");
        assert_eq!(a["coder"]["prompt"], "Be brief.");
        assert_eq!(a["coder"]["tools"], json!(["Read", "Edit"]));
        assert_eq!(a["coder"]["model"], "sonnet");
        assert_eq!(instructions(&d), "global rule");
        std::fs::remove_dir_all(d).ok();
    }
}
