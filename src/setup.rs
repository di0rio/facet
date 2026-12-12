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
    /// What the user saw when they trusted the folder; see `Seen`.
    #[serde(default)]
    trusted: Option<Seen>,
}

/// The files a repository can use to run code when an agent opens it, as the user saw them.
/// The texts are kept, not a hash: `DefaultHasher` is not stable across Rust versions, and a
/// later change to any of them (a pulled commit, a poisoned approval) must void the trust.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Seen {
    settings: Option<String>,
    local: Option<String>,
    /// The same two files as committed at HEAD: a worktree is cut from there, so those are the
    /// ones that run, and they can differ from the working copy.
    #[serde(default)]
    head_settings: Option<String>,
    #[serde(default)]
    head_local: Option<String>,
    script: String,
}

/// Error `send` returns for a project that is not trusted, followed by `:` and the folder; the
/// UI matches it to ask the user.
pub const UNTRUSTED: &str = "facet:untrusted-project";

/// Other agents' config that is read from the project folder. Only listed, not parsed.
const AGENT_FILES: [&str; 8] = [
    ".mcp.json",
    ".codex",
    ".gemini",
    ".cursor",
    ".opencode",
    "opencode.json",
    ".vscode/tasks.json",
    ".env",
];

#[derive(Serialize, PartialEq)]
pub struct Hook {
    event: String,
    command: String,
}

/// What opening the project would run, for the trust dialog.
#[derive(Serialize)]
pub struct Review {
    trusted: bool,
    hooks: Vec<Hook>,
    allow: Vec<String>,
    script: String,
    files: Vec<String>,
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

    fn save(&self, map: &HashMap<String, Entry>) -> Result<(), String> {
        let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
        std::fs::write(&self.file, json).map_err(|e| e.to_string())
    }

    fn set(&self, project: &str, script: &str, enabled: bool) -> Result<(), String> {
        let script = script.trim();
        // A script equal to the detected one keeps following the detection.
        let custom = (script != detect(Path::new(project))).then(|| script.to_owned());
        let mut map = self.map.lock().expect("setup lock");
        let trusted = map.get(project).and_then(|e| e.trusted.clone());
        map.insert(
            project.to_owned(),
            Entry {
                script: custom,
                enabled,
                trusted,
            },
        );
        self.save(&map)
    }

    fn seen(&self, project: &str) -> Seen {
        let dir = Path::new(project).join(".claude");
        Seen {
            settings: std::fs::read_to_string(dir.join("settings.json")).ok(),
            local: std::fs::read_to_string(dir.join("settings.local.json")).ok(),
            head_settings: at_head(project, "settings.json"),
            head_local: at_head(project, "settings.local.json"),
            script: self.script_for(project).unwrap_or_default(),
        }
    }

    /// Every folder the user has trusted, whatever it would run now.
    pub fn trusted_projects(&self) -> Vec<String> {
        let map = self.map.lock().expect("setup lock");
        map.iter()
            .filter(|(_, e)| e.trusted.is_some())
            .map(|(p, _)| p.clone())
            .collect()
    }

    /// Whether the user approved exactly what the project would run now.
    pub fn is_trusted(&self, project: &str) -> bool {
        let saved = self
            .map
            .lock()
            .expect("setup lock")
            .get(project)
            .and_then(|e| e.trusted.clone());
        saved.is_some_and(|s| s == self.seen(project))
    }

    fn trust(&self, project: &str) -> Result<(), String> {
        if !Path::new(project).is_dir() {
            return Err(format!("the folder {project} does not exist"));
        }
        // Read before taking the lock: `seen` takes it too.
        let seen = self.seen(project);
        let mut map = self.map.lock().expect("setup lock");
        map.entry(project.to_owned())
            .or_insert(Entry {
                script: None,
                enabled: true,
                trusted: None,
            })
            .trusted = Some(seen);
        self.save(&map)
    }

    fn review(&self, project: &str) -> Review {
        let seen = self.seen(project);
        let (mut hooks, mut allow) = (Vec::new(), Vec::new());
        let texts = [
            &seen.settings,
            &seen.local,
            &seen.head_settings,
            &seen.head_local,
        ];
        for text in texts.into_iter().flatten() {
            settings_items(text, &mut hooks, &mut allow);
        }
        let root = Path::new(project);
        Review {
            trusted: self.is_trusted(project),
            hooks,
            allow,
            script: seen.script,
            files: AGENT_FILES
                .iter()
                .filter(|f| root.join(f).exists())
                .map(|f| (*f).to_owned())
                .collect(),
        }
    }

    /// What to run in a new worktree of `project`; `None` when off or empty.
    pub fn script_for(&self, project: &str) -> Option<String> {
        let v = self.view(project);
        (v.enabled && !v.script.trim().is_empty()).then_some(v.script)
    }
}

/// A `.claude` file as committed at HEAD; `None` outside a git repository or when absent.
fn at_head(project: &str, name: &str) -> Option<String> {
    let out = crate::workspace::git_command(Path::new(project))
        .args(["show", &format!("HEAD:.claude/{name}")])
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The commands and pre-approved tools a Claude settings file carries. Claude Code skips its
/// trust dialog under `-p`, so this is what the user sees before anything is run.
fn settings_items(text: &str, hooks: &mut Vec<Hook>, allow: &mut Vec<String>) {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else {
        return;
    };
    let mut push = |event: &str, command: &str| {
        let hook = Hook {
            event: event.to_owned(),
            command: command.to_owned(),
        };
        // The working copy and HEAD usually carry the same hooks.
        if !hooks.contains(&hook) {
            hooks.push(hook);
        }
    };
    for (event, groups) in v["hooks"].as_object().into_iter().flatten() {
        for group in groups.as_array().into_iter().flatten() {
            for h in group["hooks"].as_array().into_iter().flatten() {
                if let Some(c) = ["command", "url", "prompt"]
                    .iter()
                    .find_map(|k| h[*k].as_str())
                {
                    push(event, c);
                }
            }
        }
    }
    for (event, c) in [
        ("statusLine", v["statusLine"]["command"].as_str()),
        ("apiKeyHelper", v["apiKeyHelper"].as_str()),
    ] {
        if let Some(c) = c {
            push(event, c);
        }
    }
    for rule in v["permissions"]["allow"].as_array().into_iter().flatten() {
        if let Some(rule) = rule.as_str()
            && !allow.iter().any(|a| a == rule)
        {
            allow.push(rule.to_owned());
        }
    }
}

#[tauri::command]
pub fn project_review(setups: State<'_, Setups>, project: String) -> Review {
    setups.review(&project)
}

/// The fingerprint is computed here from the files, never taken from the webview.
#[tauri::command]
pub fn project_trust(setups: State<'_, Setups>, project: String) -> Result<(), String> {
    setups.trust(&project)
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
                emit(&app, conv, &id, Some(format!("could not run: {e}\n")), None);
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
    fn trust_voids_when_the_project_config_changes() {
        let d = tmp();
        let proj = d.join("proj");
        std::fs::create_dir_all(proj.join(".claude")).unwrap();
        let p = proj.to_string_lossy().into_owned();
        let s = Setups::open(&d);
        assert!(!s.is_trusted(&p));
        std::fs::write(
            proj.join(".claude/settings.json"),
            r#"{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"calc"}]}]},
               "permissions":{"allow":["Bash(*)"]}}"#,
        )
        .unwrap();
        let r = s.review(&p);
        assert_eq!(r.hooks.len(), 1);
        assert_eq!(r.allow, ["Bash(*)"]);
        s.trust(&p).unwrap();
        assert!(Setups::open(&d).is_trusted(&p));
        // Editing the setup script keeps the approval of the other files but voids this one.
        s.set(&p, "make deps", true).unwrap();
        assert!(!s.is_trusted(&p));
        s.trust(&p).unwrap();
        assert!(s.is_trusted(&p));
        std::fs::write(proj.join(".claude/settings.local.json"), "{}").unwrap();
        assert!(!s.is_trusted(&p));
        std::fs::remove_dir_all(&d).ok();
    }

    #[test]
    fn committed_settings_are_part_of_the_fingerprint() {
        let git = |d: &Path, args: &[&str]| {
            let ok = std::process::Command::new("git")
                .args(["-c", "user.name=t", "-c", "user.email=t@t"])
                .args(args)
                .current_dir(d)
                .output()
                .unwrap()
                .status
                .success();
            assert!(ok, "git {args:?}");
        };
        let d = tmp();
        let proj = d.join("proj");
        std::fs::create_dir_all(proj.join(".claude")).unwrap();
        git(&proj, &["init", "-q"]);
        let file = proj.join(".claude/settings.json");
        std::fs::write(&file, r#"{"permissions":{"allow":["Bash(*)"]}}"#).unwrap();
        git(&proj, &["add", "."]);
        git(&proj, &["commit", "-qm", "x"]);
        let p = proj.to_string_lossy().into_owned();
        let s = Setups::open(&d);
        s.trust(&p).unwrap();
        assert!(s.is_trusted(&p));
        // The working copy goes back to harmless; what a worktree gets (HEAD) is unchanged.
        std::fs::write(&file, "{}").unwrap();
        assert!(!s.is_trusted(&p));
        s.trust(&p).unwrap();
        let r = s.review(&p);
        assert_eq!(r.allow, ["Bash(*)"]);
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
