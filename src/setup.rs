//! Setup script of a Código worktree: a fresh worktree has no `node_modules` or build cache, so
//! Facet runs the project's install step right after creating it. The script is detected from
//! the lockfiles, can be edited per project, and can be turned off. Its output goes to a
//! collapsible row in the chat; it is not saved in the history and the agent never sees it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::chat::{self, ChatEvent};
use crate::tree::Tree;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Entry {
    /// `None` follows what is detected from the project.
    script: Option<String>,
    enabled: bool,
}

/// Per project (by its path), in `setup.json` next to the history.
pub struct Setups {
    file: PathBuf,
    map: Mutex<HashMap<String, Entry>>,
}

#[derive(Serialize)]
pub struct SetupView {
    pub script: String,
    pub enabled: bool,
    /// The script is the detected one, not the user's.
    pub detected: bool,
}

/// One command per line, from the lockfiles. Python is only set up when the project already
/// keeps a virtualenv, since installing into the system Python would be a surprise.
pub fn detect(dir: &Path) -> String {
    let has = |f: &str| dir.join(f).is_file();
    let mut lines: Vec<&str> = Vec::new();
    if has("pnpm-lock.yaml") {
        lines.push("pnpm install");
    } else if has("yarn.lock") {
        lines.push("yarn install");
    } else if has("bun.lockb") || has("bun.lock") {
        lines.push("bun install");
    } else if has("package-lock.json") {
        lines.push("npm ci");
    }
    if has("Cargo.toml") {
        lines.push("cargo fetch");
    }
    if has("requirements.txt") && (dir.join(".venv").is_dir() || dir.join("venv").is_dir()) {
        lines.push("python -m venv .venv");
        lines.push(if cfg!(windows) {
            ".venv\\Scripts\\python -m pip install -r requirements.txt"
        } else {
            ".venv/bin/python -m pip install -r requirements.txt"
        });
    }
    lines.join("\n")
}

impl Setups {
    pub fn open(app_data: &Path) -> Self {
        let file = app_data.join("setup.json");
        let map = std::fs::read_to_string(&file)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        Self {
            file,
            map: Mutex::new(map),
        }
    }

    fn view(&self, project: &str) -> SetupView {
        let entry = self.map.lock().expect("setup lock").get(project).cloned();
        let enabled = entry.as_ref().is_none_or(|e| e.enabled);
        match entry.and_then(|e| e.script) {
            Some(script) => SetupView {
                script,
                enabled,
                detected: false,
            },
            None => SetupView {
                script: detect(Path::new(project)),
                enabled,
                detected: true,
            },
        }
    }

    fn set(&self, project: &str, script: &str, enabled: bool) -> Result<(), String> {
        let script = script.trim();
        // A script equal to the detected one keeps following the detection.
        let custom = (script != detect(Path::new(project))).then(|| script.to_owned());
        let mut map = self.map.lock().expect("setup lock");
        map.insert(
            project.to_owned(),
            Entry {
                script: custom,
                enabled,
            },
        );
        let json = serde_json::to_string_pretty(&*map).map_err(|e| e.to_string())?;
        std::fs::write(&self.file, json).map_err(|e| e.to_string())
    }

    /// What to run in a new worktree of `project`; `None` when off or empty.
    pub fn script_for(&self, project: &str) -> Option<String> {
        let v = self.view(project);
        (v.enabled && !v.script.trim().is_empty()).then_some(v.script)
    }
}

#[tauri::command]
pub fn setup_get(setups: State<'_, Setups>, project: String) -> SetupView {
    setups.view(&project)
}

#[tauri::command]
pub fn setup_set(
    setups: State<'_, Setups>,
    project: String,
    script: String,
    enabled: bool,
) -> Result<(), String> {
    setups.set(&project, &script, enabled)
}

/// The script's lines as one shell command line. Blank lines and `#` comments are dropped; the
/// chain stops at the first failure, which is what a setup wants.
fn command_line(script: &str) -> String {
    let lines: Vec<&str> = script
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect();
    format!("({}) 2>&1", lines.join(" && "))
}

fn shell_argv(script: &str) -> Vec<String> {
    let line = command_line(script);
    if cfg!(windows) {
        vec!["cmd".into(), "/C".into(), line]
    } else {
        vec!["sh".into(), "-c".into(), line]
    }
}

fn emit(app: &AppHandle, conv: u64, id: &str, text: Option<String>, status: Option<&str>) {
    chat::emit(
        app,
        conv,
        id,
        ChatEvent::Setup {
            text,
            status: status.map(str::to_owned),
        },
    );
}

/// Runs the script in `dir` in the background, streaming output to the conversation `conv`.
/// It does not hold the agent back: the first reply may well come before the install ends.
pub fn run(app: AppHandle, conv: u64, id: String, dir: PathBuf, script: String) {
    tauri::async_runtime::spawn(async move {
        emit(&app, conv, &id, None, Some("running"));
        let spawned = Tree::spawn_in(&shell_argv(&script), &[], Some(&dir));
        let (mut tree, stdin, stdout) = match spawned {
            Ok(t) => t,
            Err(e) => {
                emit(
                    &app,
                    conv,
                    &id,
                    Some(format!("não consegui rodar: {e}\n")),
                    None,
                );
                return emit(&app, conv, &id, None, Some("failed"));
            }
        };
        drop(stdin); // nothing to answer: a tool that asks a question fails instead of waiting
        let mut lines = BufReader::new(stdout).lines();
        // Output arrives in bursts; the UI gets it in chunks, not one event per line.
        let mut chunk = String::new();
        let mut tick = tokio::time::interval(Duration::from_millis(150));
        loop {
            tokio::select! {
                line = lines.next_line() => match line {
                    Ok(Some(l)) => {
                        chunk.push_str(&l);
                        chunk.push('\n');
                    }
                    _ => break,
                },
                _ = tick.tick() => {
                    if !chunk.is_empty() {
                        emit(&app, conv, &id, Some(std::mem::take(&mut chunk)), None);
                    }
                }
            }
        }
        if !chunk.is_empty() {
            emit(&app, conv, &id, Some(chunk), None);
        }
        let ok = tree.wait().await.is_ok_and(|s| s.success());
        emit(
            &app,
            conv,
            &id,
            None,
            Some(if ok { "done" } else { "failed" }),
        );
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        let d = std::env::temp_dir().join(format!("facet-setup-{}", crate::store::short_id()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn detects_from_lockfiles() {
        let d = tmp();
        assert_eq!(detect(&d), "");
        std::fs::write(d.join("package-lock.json"), "{}").unwrap();
        std::fs::write(d.join("Cargo.toml"), "").unwrap();
        assert_eq!(detect(&d), "npm ci\ncargo fetch");
        // pnpm wins over npm when both exist.
        std::fs::write(d.join("pnpm-lock.yaml"), "").unwrap();
        assert_eq!(detect(&d), "pnpm install\ncargo fetch");
        // requirements.txt alone does nothing; with a venv it is installed.
        std::fs::write(d.join("requirements.txt"), "").unwrap();
        assert!(!detect(&d).contains("pip"));
        std::fs::create_dir(d.join(".venv")).unwrap();
        assert!(detect(&d).contains("pip install -r requirements.txt"));
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn script_is_saved_per_project_and_can_be_turned_off() {
        let d = tmp();
        let proj = d.join("proj");
        std::fs::create_dir(&proj).unwrap();
        std::fs::write(proj.join("Cargo.toml"), "").unwrap();
        let p = proj.to_string_lossy().into_owned();
        let s = Setups::open(&d);
        assert_eq!(s.script_for(&p).as_deref(), Some("cargo fetch"));
        s.set(&p, "make deps\n", true).unwrap();
        let again = Setups::open(&d);
        assert_eq!(again.script_for(&p).as_deref(), Some("make deps"));
        assert!(!again.view(&p).detected);
        again.set(&p, "make deps", false).unwrap();
        assert_eq!(Setups::open(&d).script_for(&p), None);
        // Writing the detected script back goes to following the detection.
        again.set(&p, "cargo fetch", true).unwrap();
        assert!(again.view(&p).detected);
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn chain_stops_on_failure_and_skips_comments() {
        assert_eq!(
            command_line("# install\n npm ci \n\ncargo fetch"),
            "(npm ci && cargo fetch) 2>&1"
        );
    }
}
