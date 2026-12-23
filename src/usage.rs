//! Plan usage read from files the official CLIs already write; never from tokens.
//!
//! Sources verified on a real install:
//! - Codex: every `token_count` event in `~/.codex/sessions/**/rollout-*.jsonl` carries
//!   `rate_limits` with `primary`/`secondary` windows (`used_percent`, `window_minutes`,
//!   `resets_at`). It is as fresh as the last Codex turn, which is why it is read lazily.
//! - Claude: the stream-json `rate_limit_event` (see `claude.rs`), no file involved.
//!
//! On demand, with zero model tokens (Claude and Codex verified live):
//! - Claude: the `get_usage` control request of `claude -p`, which the Agent SDK uses: windows,
//!   plan, credits and what weighed on the usage. Experimental, so when it gives no window
//!   `claude -p /usage` is read instead (0 tokens): "Current session: N% used · resets ...".
//! - Codex: `/status` sent through codex-acp is a local command; its reply has
//!   "<name> limit:** N% left (resets ...)".
//! - Grok: not asked. `/usage` over ACP was never verified to be a local command; if Grok
//!   treats it as a prompt, every refresh would be a paid model turn. It stays "—".
//! - Gemini (Antigravity): no command exists, so it stays "—".
//! - Cursor: no local command or file has the plan's usage (only the web dashboard), so "—".
//! - OpenCode: no plan limit (it runs the user's providers, or its free models), so no window:
//!   `opencode stats --days 7` gives the week's real tokens and cost, read from its own DB.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use std::time::Duration;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    ContentBlock, InitializeRequest, NewSessionRequest, PromptRequest, RequestPermissionOutcome,
    RequestPermissionRequest, RequestPermissionResponse, SessionNotification, SessionUpdate,
    TextContent,
};
use agent_client_protocol::{Agent, Client};
use serde::Serialize;
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command as Process;

use crate::chat::UsageWindow;

#[derive(Serialize, Debug, PartialEq)]
pub struct PlanUsage {
    pub windows: Vec<UsageWindow>,
    pub source: &'static str,
    /// What was spent, for an agent with no limit to fill (OpenCode).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spend: Option<Spend>,
    /// Claude: the rest of its report.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Details>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Spend {
    /// Input, output and cache tokens together, like the per-reply line in the chat.
    pub tokens: u64,
    pub cost_usd: f64,
    pub days: u32,
}

const SPEND_DAYS: u32 = 7;

async fn opencode_spend() -> Option<Spend> {
    let argv = crate::acp::argv(&["opencode"]);
    let mut cmd = Process::new(&argv[0]);
    cmd.args(&argv[1..]);
    cmd.args(["stats", "--days", &SPEND_DAYS.to_string(), "--pure"]);
    #[cfg(windows)]
    cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    let out = tokio::time::timeout(
        Duration::from_secs(25),
        cmd.current_dir(std::env::temp_dir())
            .stdin(std::process::Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    parse_opencode_stats(&String::from_utf8_lossy(&out.stdout), SPEND_DAYS)
}

/// Rows of the "COST & TOKENS" box: "│Input       17.5M │", "│Total Cost   $0.00 │".
fn parse_opencode_stats(text: &str, days: u32) -> Option<Spend> {
    let value = |label: &str| {
        text.lines().find_map(|l| {
            let row = l.trim().trim_matches('│').trim();
            let rest = row.strip_prefix(label)?;
            // "Input" must not match "Input Tokens"-like labels with more words.
            rest.starts_with(char::is_whitespace).then(|| rest.trim())
        })
    };
    let count = |label: &str| value(label).and_then(parse_si);
    let tokens = ["Input", "Output", "Cache Read", "Cache Write"]
        .iter()
        .map(|l| count(l))
        .collect::<Option<Vec<f64>>>()?
        .into_iter()
        .sum::<f64>();
    let cost_usd = value("Total Cost")?
        .trim_start_matches('$')
        .replace(',', "")
        .parse()
        .ok()?;
    Some(Spend {
        tokens: tokens.round() as u64,
        cost_usd,
        days,
    })
}

/// "17.5M", "171.3K", "2,563", "0".
fn parse_si(s: &str) -> Option<f64> {
    let s = s.replace(',', "");
    let (num, mult) = match s.chars().last()? {
        'K' => (&s[..s.len() - 1], 1e3),
        'M' => (&s[..s.len() - 1], 1e6),
        'B' => (&s[..s.len() - 1], 1e9),
        _ => (s.as_str(), 1.0),
    };
    Some(num.parse::<f64>().ok()? * mult)
}

/// Rollout files can be megabytes; the newest event is at the end.
const TAIL_BYTES: u64 = 512 * 1024;
/// How many recent rollouts to try before giving up (a fresh one may not have a turn yet).
const MAX_FILES: usize = 12;

fn window_label(minutes: i64) -> String {
    match minutes {
        300 => "5h".into(),
        10_080 => "7d".into(),
        m if m > 0 && m % 1440 == 0 => format!("{}d", m / 1440),
        m if m > 0 && m % 60 == 0 => format!("{}h", m / 60),
        m => format!("{m}min"),
    }
}

/// Windows from one rollout line, or `None` when the line is not a `token_count` with limits.
/// Windows that already reset are dropped: their percentage describes a period that is over.
fn parse_codex_line(line: &str, now: i64) -> Option<Vec<UsageWindow>> {
    if !line.contains("\"rate_limits\"") {
        return None;
    }
    let v: Value = serde_json::from_str(line).ok()?;
    let limits = v
        .pointer("/payload/rate_limits")
        .filter(|l| l.is_object())?;
    let windows = ["primary", "secondary"]
        .iter()
        .filter_map(|k| {
            let w = &limits[k];
            let resets_at = w["resets_at"].as_i64()?;
            (resets_at > now).then(|| UsageWindow {
                name: window_label(w["window_minutes"].as_i64().unwrap_or(0)),
                used: (w["used_percent"].as_f64().unwrap_or(0.0) / 100.0).clamp(0.0, 1.0),
                resets_at: Some(resets_at),
                resets_text: None,
            })
        })
        .collect();
    Some(windows)
}

fn sorted_desc(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|e| Some(e.ok()?.path()))
        .collect();
    v.sort_unstable_by(|a, b| b.cmp(a));
    v
}

/// Newest rollouts first: the tree is `YYYY/MM/DD/rollout-<timestamp>-<id>.jsonl`.
fn recent_rollouts(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for year in sorted_desc(root) {
        for month in sorted_desc(&year) {
            for day in sorted_desc(&month) {
                files.extend(
                    sorted_desc(&day)
                        .into_iter()
                        .filter(|f| f.extension().is_some_and(|e| e == "jsonl")),
                );
                if files.len() >= MAX_FILES {
                    return files;
                }
            }
        }
    }
    files
}

fn tail(path: &Path) -> Option<String> {
    let mut f = fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    f.seek(SeekFrom::Start(len.saturating_sub(TAIL_BYTES)))
        .ok()?;
    let mut buf = Vec::new();
    f.read_to_end(&mut buf).ok()?;
    Some(String::from_utf8_lossy(&buf).into_owned())
}

fn codex(root: &Path, now: i64) -> Option<PlanUsage> {
    for file in recent_rollouts(root).into_iter().take(MAX_FILES) {
        let Some(text) = tail(&file) else { continue };
        // The first line of a tail may be cut in half; it just fails to parse.
        if let Some(windows) = text
            .lines()
            .rev()
            .find_map(|l| parse_codex_line(l, now))
            .filter(|w| !w.is_empty())
        {
            return Some(PlanUsage {
                windows,
                source: "Codex",
                spend: None,
                details: None,
            });
        }
    }
    None
}

pub(crate) fn codex_home() -> Option<PathBuf> {
    std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
            Some(PathBuf::from(home).join(".codex"))
        })
}

/// Window name from the text before the colon ("Current session", "codex Weekly limit").
fn canon_label(prefix: &str) -> String {
    let p = prefix.to_lowercase();
    if p.contains("session") || p.contains("5h") || p.contains("5 hour") || p.contains("5-hour") {
        "5h".into()
    } else if p.contains("week") {
        "7d".into()
    } else if p.contains("day") {
        "1d".into()
    } else {
        prefix.trim().chars().take(12).collect()
    }
}

/// Windows from a CLI's plain-text usage reply: lines like
/// "Current session: 75% used · resets Nov 29, 4:19pm (America/Sao_Paulo)" or
/// "**codex Weekly limit:** 76% left (resets 06:34 on 9 de dez.)".
/// The first line per window name wins (Claude lists per-model weeks after "all models").
fn parse_percent_lines(text: &str) -> Vec<UsageWindow> {
    let mut out: Vec<UsageWindow> = Vec::new();
    for line in text.lines() {
        let line = line.replace("**", "");
        let Some((prefix, rest)) = line.split_once(':') else {
            continue;
        };
        let Some((num, after)) = rest.trim().split_once('%') else {
            continue;
        };
        let Ok(n) = num.trim().parse::<f64>() else {
            continue;
        };
        let after = after.trim_start();
        let used = if after.starts_with("left") || after.starts_with("remaining") {
            100.0 - n
        } else if after.starts_with("used") {
            n
        } else {
            continue;
        };
        // "Current week (Opus)" and the like are per-model extras, not the plan's window.
        let lower = prefix.to_lowercase();
        if lower.contains('(') && !lower.contains("all models") {
            continue;
        }
        let name = canon_label(prefix);
        if out.iter().any(|w| w.name == name) {
            continue;
        }
        let resets_text = after.split_once("resets ").map(|(_, r)| {
            let r = r.trim().trim_end_matches(')');
            // Drop the trailing "(America/Sao_Paulo)" of Claude's format.
            r.split(" (").next().unwrap_or(r).trim().to_owned()
        });
        out.push(UsageWindow {
            name,
            used: (used / 100.0).clamp(0.0, 1.0),
            resets_at: None,
            resets_text,
        });
    }
    out
}

/// What Claude's own report has besides the plan's windows. Shapes in the Agent SDK's
/// `SDKControlGetUsageResponse`, which is marked experimental: whatever is missing is left out.
#[derive(Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    /// "pro", "max"...
    pub plan: Option<String>,
    /// Weekly limits of a single model, named by the server ("Fable").
    pub models: Vec<UsageWindow>,
    pub credits: Option<Credits>,
    pub day: Option<Habits>,
    pub week: Option<Habits>,
}

/// Paid usage past the plan's limits, in whole units of `currency`.
#[derive(Serialize, Debug, PartialEq)]
pub struct Credits {
    pub used: f64,
    pub limit: Option<f64>,
    pub currency: String,
}

/// What weighed on the usage, from the transcripts on this computer. Shares overlap.
#[derive(Serialize, Debug, PartialEq)]
pub struct Habits {
    pub requests: u64,
    pub sessions: u64,
    pub tips: Vec<Tip>,
    pub agents: Vec<Share>,
    pub skills: Vec<Share>,
    pub plugins: Vec<Share>,
    pub mcps: Vec<Share>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Tip {
    pub pct: f64,
    pub title: String,
    pub detail: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Share {
    pub name: String,
    pub pct: f64,
}

fn report_window(name: &str, w: &Value) -> Option<UsageWindow> {
    let whole = w["utilization"].as_f64()?;
    // The precise one can read just under 100 on an account that is already blocked.
    let pct = match w["utilization_precise"].as_f64() {
        Some(p) if whole < 100.0 => p,
        _ => whole,
    };
    Some(UsageWindow {
        name: name.to_owned(),
        used: (pct / 100.0).clamp(0.0, 1.0),
        resets_at: None,
        resets_text: w["resets_at"].as_str().map(str::to_owned),
    })
}

fn habits(v: &Value) -> Option<Habits> {
    let list = |key: &str| v[key].as_array().map(Vec::as_slice).unwrap_or_default();
    let shares = |key: &str| {
        list(key)
            .iter()
            .filter_map(|s| {
                Some(Share {
                    name: s["name"].as_str()?.to_owned(),
                    pct: s["pct"].as_f64()?,
                })
            })
            .take(3)
            .collect()
    };
    Some(Habits {
        requests: v["request_count"].as_u64()?,
        sessions: v["session_count"].as_u64()?,
        tips: list("recommendations")
            .iter()
            .filter_map(|r| {
                Some(Tip {
                    pct: r["pct"].as_f64()?,
                    title: r["title"].as_str()?.to_owned(),
                    detail: r["detail"].as_str().map(str::to_owned),
                })
            })
            .collect(),
        agents: shares("agents"),
        skills: shares("skills"),
        plugins: shares("plugins"),
        mcps: shares("mcp_servers"),
    })
}

/// The answer to `get_usage`. `None` when it has no window: the caller then asks the old way.
fn parse_report(v: &Value) -> Option<(Vec<UsageWindow>, Details)> {
    let limits = &v["rate_limits"];
    let windows: Vec<_> = [("5h", "five_hour"), ("7d", "seven_day")]
        .iter()
        .filter_map(|(name, key)| report_window(name, &limits[key]))
        .collect();
    if windows.is_empty() {
        return None;
    }
    let extra = &limits["extra_usage"];
    let digits = extra["decimal_places"].as_i64().unwrap_or(2);
    let whole = |minor: &Value| Some(minor.as_f64()? / 10f64.powi(i32::try_from(digits).ok()?));
    let used = whole(&extra["used_credits"]).unwrap_or(0.0);
    // Off and never spent: nothing to say about it.
    let credits = (extra["is_enabled"] == true || used > 0.0).then(|| Credits {
        used,
        limit: whole(&extra["monthly_limit"]),
        currency: extra["currency"].as_str().unwrap_or("USD").to_owned(),
    });
    let details = Details {
        plan: v["subscription_type"].as_str().map(str::to_owned),
        models: limits["model_scoped"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
            .iter()
            .filter_map(|m| report_window(m["display_name"].as_str()?, m))
            .collect(),
        credits,
        day: habits(&v["behaviors"]["day"]),
        week: habits(&v["behaviors"]["week"]),
    };
    Some((windows, details))
}

/// Claude's structured report, asked of the CLI itself as the Agent SDK does (`get_usage`): no
/// prompt is sent, so no model turn and no tokens.
async fn claude_report(home: Option<&Path>) -> Option<(Vec<UsageWindow>, Details)> {
    let mut child = claude_cmd(home)
        .args(["--input-format", "stream-json"])
        .args(["--output-format", "stream-json", "--verbose"])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .ok()?;
    let ask = serde_json::json!({
        "type": "control_request",
        "request_id": "facet-usage",
        "request": { "subtype": "get_usage" },
    });
    // Kept open until the answer: at the end of its input the CLI leaves.
    let mut stdin = child.stdin.take()?;
    stdin.write_all(format!("{ask}\n").as_bytes()).await.ok()?;
    let mut lines = BufReader::new(child.stdout.take()?).lines();
    let answer = async {
        while let Ok(Some(line)) = lines.next_line().await {
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if v["type"] == "control_response" {
                return parse_report(&v["response"]["response"]);
            }
        }
        None
    };
    tokio::time::timeout(Duration::from_secs(15), answer)
        .await
        .ok()?
}

/// A `claude -p` that loads nothing of the user's: it only answers about itself.
fn claude_cmd(home: Option<&Path>) -> Process {
    let argv = crate::acp::argv(&["claude"]);
    let mut cmd = Process::new(&argv[0]);
    cmd.args(&argv[1..]);
    cmd.args(["-p", "--strict-mcp-config"]);
    cmd.args(["--setting-sources", "project", "--tools", ""]);
    cmd.envs(crate::accounts::env("claude", home));
    #[cfg(windows)]
    cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    cmd.current_dir(std::env::temp_dir()).kill_on_drop(true);
    cmd
}

/// `claude -p /usage`: a local command, so no model turn and no tokens (checked: cost 0, 0 in,
/// 0 out). Run it from PowerShell or cmd when testing by hand: Git Bash turns `/usage` into a
/// path and it becomes a paid prompt.
async fn claude_usage(home: Option<&Path>) -> Option<Vec<UsageWindow>> {
    let out = tokio::time::timeout(
        Duration::from_secs(25),
        claude_cmd(home)
            .args(["--output-format", "json", "/usage"])
            .stdin(std::process::Stdio::null())
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    let v: Value = serde_json::from_slice(&out.stdout).ok()?;
    let windows = parse_percent_lines(v["result"].as_str()?);
    (!windows.is_empty()).then_some(windows)
}

/// One local slash command through an ACP agent, in a throwaway session: the reply text,
/// or `None` on any failure or after `secs`.
async fn acp_ask(
    spec: &crate::acp::Spec,
    home: Option<&Path>,
    prompt: &'static str,
    secs: u64,
) -> Option<String> {
    let mut env = tokio::task::spawn_blocking(spec.env).await.ok()?;
    env.extend(crate::accounts::env(spec.id, home));
    let (agent, _tree) = crate::acp::launch(spec.args, &env).ok()?;
    let text = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let sink = text.clone();
    let run = Client
        .v1()
        .on_receive_notification(
            async move |n: SessionNotification, _cx| {
                if let SessionUpdate::AgentMessageChunk(c) = n.update
                    && let ContentBlock::Text(t) = c.content
                    && let Ok(mut s) = sink.lock()
                {
                    s.push_str(&t.text);
                }
                Ok(())
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .on_receive_request(
            async move |_req: RequestPermissionRequest, responder, _cx| {
                responder.respond(RequestPermissionResponse::new(
                    RequestPermissionOutcome::Cancelled,
                ))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .connect_with(agent, async move |cx: ConnectionTo<Agent>| {
            cx.send_request(InitializeRequest::new(ProtocolVersion::V1))
                .block_task()
                .await?;
            let s = cx
                .send_request(NewSessionRequest::new(std::env::temp_dir()))
                .block_task()
                .await?;
            cx.send_request(PromptRequest::new(
                s.session_id,
                vec![ContentBlock::Text(TextContent::new(prompt))],
            ))
            .block_task()
            .await?;
            Ok(())
        });
    tokio::time::timeout(Duration::from_secs(secs), run)
        .await
        .ok()?
        .ok()?;
    let text = text.lock().ok()?.clone();
    Some(text)
}

async fn acp_usage(
    spec: &crate::acp::Spec,
    home: Option<&Path>,
    prompt: &'static str,
) -> Option<Vec<UsageWindow>> {
    let windows = parse_percent_lines(&acp_ask(spec, home, prompt, 40).await?);
    (!windows.is_empty()).then_some(windows)
}

#[tauri::command]
pub async fn plan_usage(
    app: tauri::AppHandle,
    agent: String,
    account: Option<String>,
) -> Option<PlanUsage> {
    use tauri::Manager;
    let home = app
        .state::<crate::accounts::Accounts>()
        .dir(&agent, account.as_deref());
    let home = home.as_deref();
    let now = i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs()).ok()?;
    if agent == "claude" {
        let (windows, details) = match claude_report(home).await {
            Some((windows, details)) => (windows, Some(details)),
            // A CLI from before `get_usage`, or one that changed its shape.
            None => (claude_usage(home).await?, None),
        };
        return Some(PlanUsage {
            windows,
            source: "Claude",
            spend: None,
            details,
        });
    }
    let (windows, source) = match agent.as_str() {
        "codex" => {
            let live = acp_usage(&crate::acp::CODEX, home, "/status").await;
            let file = || {
                let dir = home.map(Path::to_path_buf).or_else(codex_home)?;
                codex(&dir.join("sessions"), now).map(|u| u.windows)
            };
            (live.or_else(file), "Codex")
        }
        // agy advertises no usage/stats command (checked live), so there is nothing to ask.
        // TODO: revisit if Antigravity adds one.
        "opencode" => {
            return opencode_spend().await.map(|spend| PlanUsage {
                windows: Vec::new(),
                source: "OpenCode",
                spend: Some(spend),
                details: None,
            });
        }
        _ => (None, ""),
    };
    windows.map(|windows| PlanUsage {
        windows,
        source,
        spend: None,
        details: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // Copied from a real rollout with the numbers changed.
    const LINE: &str = r#"{"timestamp":"2026-01-02T03:04:05.000Z","ordinal":16,"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"total_tokens":105},"model_context_window":258400},"rate_limits":{"limit_id":"codex","limit_name":null,"primary":{"used_percent":23.0,"window_minutes":300,"resets_at":2000000000},"secondary":{"used_percent":8.5,"window_minutes":10080,"resets_at":2000500000},"credits":{"has_credits":false,"unlimited":false,"balance":null},"plan_type":"plus"}}}"#;

    // Trimmed from a real `opencode stats` run.
    const STATS: &str = "┌──────────┐\n│                    COST & TOKENS                       │\n├──┤\n│Total Cost                                        $1.25 │\n│Avg Cost/Day                                      $0.18 │\n│Avg Tokens/Session                                 2.2M │\n│Input                                             17.5M │\n│Output                                             1.6M │\n│Cache Read                                       149.2M │\n│Cache Write                                           0 │\n└──┘\n";

    #[test]
    fn reads_opencode_spend() {
        let s = parse_opencode_stats(STATS, 7).unwrap();
        assert_eq!(s.tokens, 168_300_000);
        assert!((s.cost_usd - 1.25).abs() < 1e-9);
        assert_eq!(parse_opencode_stats("no box here", 7), None);
        assert_eq!(parse_si("171.3K"), Some(171_300.0));
        assert_eq!(parse_si("2,563"), Some(2563.0));
    }

    #[test]
    fn parses_both_windows() {
        let w = parse_codex_line(LINE, 1_900_000_000).unwrap();
        assert_eq!(w.len(), 2);
        assert_eq!((w[0].name.as_str(), w[0].used), ("5h", 0.23));
        assert_eq!(
            (w[1].name.as_str(), w[1].resets_at),
            ("7d", Some(2_000_500_000))
        );
    }

    #[test]
    fn drops_windows_that_already_reset() {
        let w = parse_codex_line(LINE, 2_000_100_000).unwrap();
        assert_eq!(w.len(), 1);
        assert_eq!(w[0].name, "7d");
    }

    #[test]
    fn null_secondary_and_other_lines() {
        let line = LINE.replace(
            r#""secondary":{"used_percent":8.5,"window_minutes":10080,"resets_at":2000500000}"#,
            r#""secondary":null"#,
        );
        assert_eq!(parse_codex_line(&line, 0).unwrap().len(), 1);
        assert!(parse_codex_line(r#"{"type":"event_msg"}"#, 0).is_none());
        assert!(parse_codex_line("not json \"rate_limits\"", 0).is_none());
    }

    #[test]
    fn parses_claude_usage_lines() {
        let text = "You are currently using your subscription\n\nCurrent session: 75% used · resets Nov 29, 4:19pm (America/Sao_Paulo)\nCurrent week (all models): 24% used · resets Dec 5, 6:59am (America/Sao_Paulo)\nCurrent week (Opus): 3% used · resets Dec 5, 6:59am (America/Sao_Paulo)\n";
        let w = parse_percent_lines(text);
        assert_eq!(w.len(), 2);
        assert_eq!((w[0].name.as_str(), w[0].used), ("5h", 0.75));
        assert_eq!(w[0].resets_text.as_deref(), Some("Nov 29, 4:19pm"));
        assert_eq!((w[1].name.as_str(), w[1].used), ("7d", 0.24));
        assert_eq!(w[1].resets_text.as_deref(), Some("Dec 5, 6:59am"));
    }

    #[test]
    fn reads_claudes_report() {
        // Trimmed from a real answer of claude 2.1.357; the model row follows the SDK's type.
        let mut v = serde_json::json!({
            "subscription_type": "pro",
            "rate_limits": {
                "five_hour": { "utilization": 95, "utilization_precise": 94.4, "resets_at": "2026-12-23T16:10:00+00:00" },
                "seven_day": { "utilization": 100, "utilization_precise": 99.7, "resets_at": null },
                "seven_day_opus": null,
                "model_scoped": [{ "display_name": "Fable", "utilization": 12, "resets_at": "2026-12-26T10:00:00+00:00" }],
                "extra_usage": { "is_enabled": true, "monthly_limit": 1000, "used_credits": 363, "currency": "USD", "decimal_places": 2 }
            },
            "behaviors": { "day": {
                "request_count": 837, "session_count": 25,
                "recommendations": [{ "key": "high_parallel", "pct": 16, "title": "Run fewer sessions at once", "detail": "up to 5 at once" }],
                "agents": [{ "name": "revisor", "pct": 6 }], "skills": []
            }, "week": null }
        });
        let (w, d) = parse_report(&v).unwrap();
        assert_eq!(w[0].name, "5h");
        assert!((w[0].used - 0.944).abs() < 1e-9);
        assert_eq!(
            w[0].resets_text.as_deref(),
            Some("2026-12-23T16:10:00+00:00")
        );
        // Blocked is blocked, whatever the decimals say.
        assert_eq!((w[1].name.as_str(), w[1].used), ("7d", 1.0));
        assert_eq!(
            (d.models[0].name.as_str(), d.models[0].used),
            ("Fable", 0.12)
        );
        let c = d.credits.unwrap();
        assert_eq!(
            (c.used, c.limit, c.currency.as_str()),
            (3.63, Some(10.0), "USD")
        );
        let day = d.day.unwrap();
        assert_eq!((day.requests, day.sessions), (837, 25));
        assert_eq!(day.tips[0].detail.as_deref(), Some("up to 5 at once"));
        assert_eq!(day.agents[0].name, "revisor");
        assert!(d.week.is_none());

        // Credits off and never spent are not shown; no windows at all means asking the old way.
        v["rate_limits"]["extra_usage"] =
            serde_json::json!({ "is_enabled": false, "monthly_limit": 1000, "used_credits": 0 });
        assert!(parse_report(&v).unwrap().1.credits.is_none());
        assert!(parse_report(&serde_json::json!({ "rate_limits": null })).is_none());
    }

    /// Against the installed CLI and its login: `cargo test -- --ignored claude_usage_live`.
    #[tokio::test]
    #[ignore = "needs a logged-in claude"]
    async fn claude_usage_live() {
        let (w, d) = claude_report(None).await.expect("get_usage");
        println!("{w:?}\n{d:?}");
        let old = claude_usage(None).await.expect("/usage");
        println!("{old:?}");
        assert_eq!(w.len(), old.len());
    }

    #[test]
    fn parses_codex_status_lines() {
        let w = parse_percent_lines(
            "**codex Weekly limit:** 76% left (resets 06:34 on 9 de dez.)\n**5h limit:** 90% left (resets 12:00)",
        );
        assert_eq!(w.len(), 2);
        assert_eq!((w[0].name.as_str(), w[0].used), ("7d", 0.24));
        assert_eq!(w[0].resets_text.as_deref(), Some("06:34 on 9 de dez."));
        assert_eq!(w[1].name, "5h");
        assert!((w[1].used - 0.1).abs() < 1e-9);
        assert!(parse_percent_lines("nada de limites aqui: 50 coisas").is_empty());
    }

    #[test]
    fn labels() {
        assert_eq!(window_label(43_200), "30d");
        assert_eq!(window_label(120), "2h");
        assert_eq!(window_label(45), "45min");
    }
}
