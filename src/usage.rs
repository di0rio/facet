//! Plan usage read from files the official CLIs already write; never from tokens.
//!
//! Sources verified on a real install:
//! - Codex: every `token_count` event in `~/.codex/sessions/**/rollout-*.jsonl` carries
//!   `rate_limits` with `primary`/`secondary` windows (`used_percent`, `window_minutes`,
//!   `resets_at`). It is as fresh as the last Codex turn, which is why it is read lazily.
//! - Claude: the stream-json `rate_limit_event` (see `claude.rs`), no file involved.
//!
//! Gemini has no local usage file and `grok usage` needs Grok's background service, so both
//! stay unknown ("—" in the UI) instead of guessing.

use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;

use crate::chat::UsageWindow;

#[derive(Serialize, Debug, PartialEq)]
pub struct PlanUsage {
    pub windows: Vec<UsageWindow>,
    pub source: &'static str,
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
            });
        }
    }
    None
}

fn codex_home() -> Option<PathBuf> {
    std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
            Some(PathBuf::from(home).join(".codex"))
        })
}

#[tauri::command]
pub fn plan_usage(agent: String) -> Option<PlanUsage> {
    let now = i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs()).ok()?;
    match agent.as_str() {
        "codex" => codex(&codex_home()?.join("sessions"), now),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Copied from a real rollout with the numbers changed.
    const LINE: &str = r#"{"timestamp":"2026-01-02T03:04:05.000Z","ordinal":16,"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"total_tokens":105},"model_context_window":258400},"rate_limits":{"limit_id":"codex","limit_name":null,"primary":{"used_percent":23.0,"window_minutes":300,"resets_at":2000000000},"secondary":{"used_percent":8.5,"window_minutes":10080,"resets_at":2000500000},"credits":{"has_credits":false,"unlimited":false,"balance":null},"plan_type":"plus"}}}"#;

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
    fn labels() {
        assert_eq!(window_label(43_200), "30d");
        assert_eq!(window_label(120), "2h");
        assert_eq!(window_label(45), "45min");
    }
}
