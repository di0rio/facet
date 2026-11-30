//! rtk-oss (Apache-2.0) compresses what shell commands print before the model reads it. It is
//! bundled with the app (`scripts/fetch-rtk.*`), hooked into the agent's Bash tool for one
//! process only, and never installed into the user's own CLI config. When the binary is
//! missing everything here quietly does nothing.

use std::path::{Path, PathBuf};

use serde_json::json;
use tauri::{AppHandle, Manager};

#[derive(Clone)]
pub struct Rtk {
    bin: PathBuf,
    /// Facet's own folder for rtk: its database and the settings file handed to Claude.
    dir: PathBuf,
}

const EXE: &str = if cfg!(windows) { "rtk.exe" } else { "rtk" };

/// Bundled resource first, then next to the executable, then the dev checkout's `binaries/`.
fn find(app: &AppHandle) -> Option<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(r) = app.path().resource_dir() {
        dirs.push(r.join("rtk"));
        dirs.push(r);
    }
    if let Some(d) = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(Path::to_path_buf))
    {
        dirs.push(d);
    }
    if cfg!(debug_assertions) {
        dirs.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries"));
    }
    dirs.into_iter().map(|d| d.join(EXE)).find(|p| p.is_file())
}

impl Rtk {
    pub fn locate(app: &AppHandle) -> Option<Self> {
        let bin = find(app)?;
        let dir = app.path().app_data_dir().ok()?.join("rtk");
        std::fs::create_dir_all(&dir).ok()?;
        Some(Self { bin, dir })
    }

    /// Environment for the agent process: the rewritten `rtk ...` commands must resolve, the
    /// history stays in Facet's folder, and nothing is reported anywhere.
    pub fn env(&self) -> Vec<(&'static str, String)> {
        let mut paths = vec![self.bin.parent().map(Path::to_path_buf).unwrap_or_default()];
        if let Some(p) = std::env::var_os("PATH") {
            paths.extend(std::env::split_paths(&p));
        }
        let path = std::env::join_paths(paths).unwrap_or_default();
        vec![
            ("PATH", path.to_string_lossy().into_owned()),
            (
                "RTK_DB_PATH",
                self.dir.join("history.db").to_string_lossy().into_owned(),
            ),
            ("RTK_TELEMETRY_DISABLED", "1".into()),
            ("RTK_SUPPRESS_HOOK_WARNING", "1".into()),
        ]
    }

    /// The path to give `claude --settings`. A file, not inline JSON: the CLI may be started
    /// through `cmd /C` (npm shims), which would mangle the quotes of a JSON argument.
    pub fn claude_settings(&self) -> Option<PathBuf> {
        let file = self.dir.join("claude-settings.json");
        std::fs::write(&file, claude_settings_json(&self.bin)).ok()?;
        Some(file)
    }
}

/// A PreToolUse hook on Bash. rtk fails open: any trouble leaves the command as it was.
fn claude_settings_json(bin: &Path) -> String {
    let command = format!("\"{}\" hook claude", bin.display());
    json!({
        "hooks": { "PreToolUse": [
            { "matcher": "Bash", "hooks": [{ "type": "command", "command": command }] }
        ] }
    })
    .to_string()
}

#[tauri::command]
pub fn rtk_available(app: AppHandle) -> bool {
    find(&app).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_json_quotes_a_path_with_spaces() {
        let s = claude_settings_json(Path::new(r"C:\Program Files\Facet\rtk.exe"));
        let v: serde_json::Value = serde_json::from_str(&s).unwrap();
        let hook = &v["hooks"]["PreToolUse"][0];
        assert_eq!(hook["matcher"], "Bash");
        assert_eq!(
            hook["hooks"][0]["command"],
            r#""C:\Program Files\Facet\rtk.exe" hook claude"#
        );
    }
}
