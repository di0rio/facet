//! Código mode's side panel and `@` picker: the project's files and what changed in them.
//! Read-only: nothing here writes to the project (the agent does that), and nothing here
//! talks to a model, so it costs no tokens.

use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use tauri::State;

use crate::store::Store;

/// A huge monorepo would otherwise freeze the tree; the picker still finds the first ones.
const MAX_FILES: usize = 20_000;
/// What `@` may attach. Bigger files are refused up front: they would eat the context.
pub const MENTION_MAX: u64 = 100 * 1024;
const DIFF_MAX: usize = 200 * 1024;
/// Folders nobody wants in a tree when there is no `.gitignore` to say so.
const SKIP_DIRS: [&str; 5] = [".git", "node_modules", "target", "__pycache__", ".venv"];

/// Runs git in `dir` and returns its raw stdout. Arguments go straight to the process, never
/// through a shell, and pathspecs are taken literally so a file name cannot act as a pattern.
pub fn git_bytes(dir: &Path, args: &[&str], env: &[(&str, &OsStr)]) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(dir)
        .args(args)
        .env("GIT_LITERAL_PATHSPECS", "1");
    for (k, v) in env {
        cmd.env(k, v);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("não consegui rodar o git ({e}). Ele está instalado e no PATH?"))?;
    if out.status.success() {
        Ok(out.stdout)
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_owned())
    }
}

fn walk(dir: &Path) -> Vec<String> {
    let mut files = Vec::new();
    let mut stack = vec![PathBuf::new()];
    while let Some(rel) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(dir.join(&rel)) else {
            continue;
        };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let Ok(kind) = e.file_type() else { continue };
            if kind.is_dir() {
                if !SKIP_DIRS.contains(&name.as_str()) {
                    stack.push(rel.join(&name));
                }
            } else if kind.is_file() {
                files.push(rel.join(&name).to_string_lossy().replace('\\', "/"));
            }
            if files.len() >= MAX_FILES {
                return files;
            }
        }
    }
    files
}

/// Tracked and untracked-but-not-ignored files, which is what `.gitignore` is for. Folders
/// that are not repositories fall back to a walk.
fn list_files(dir: &Path) -> Vec<String> {
    let mut files = match git_bytes(
        dir,
        &[
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
        ],
        &[],
    ) {
        Ok(out) => out
            .split(|&b| b == 0)
            .filter(|p| !p.is_empty())
            .map(|p| String::from_utf8_lossy(p).into_owned())
            // A file deleted from disk is still in the index until the deletion is staged.
            .filter(|p| dir.join(p).is_file())
            .take(MAX_FILES)
            .collect(),
        Err(_) => walk(dir),
    };
    files.sort_unstable();
    files.dedup();
    files
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Change {
    pub path: String,
    /// `M`odified, `A`dded, `D`eleted, `R`enamed, `U`nmerged or `?` for untracked.
    pub kind: String,
    pub staged: bool,
}

/// Parses `git status --porcelain=v1 -z`: `XY path\0`, and a renamed file is followed by
/// its old name as an entry of its own.
fn parse_status(raw: &[u8]) -> Vec<Change> {
    let mut out = Vec::new();
    let mut entries = raw.split(|&b| b == 0).filter(|e| !e.is_empty());
    while let Some(e) = entries.next() {
        if e.len() < 4 {
            continue;
        }
        let (x, y) = (e[0] as char, e[1] as char);
        let path = String::from_utf8_lossy(&e[3..]).into_owned();
        if x == 'R' || x == 'C' {
            entries.next();
        }
        let kind = match (x, y) {
            ('?', _) => '?',
            ('U', _) | (_, 'U') | ('A', 'A') | ('D', 'D') => 'U',
            (' ', y) => y,
            (x, _) => x,
        };
        out.push(Change {
            path,
            kind: kind.to_string(),
            staged: x != ' ' && x != '?',
        });
    }
    out
}

/// A path the UI sent, kept inside `dir`. Symlinks that lead out are caught by canonicalizing.
fn inside(dir: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel = Path::new(rel);
    if rel.is_absolute()
        || rel
            .components()
            .any(|c| matches!(c, Component::ParentDir | Component::Prefix(_)))
    {
        return Err("caminho fora do projeto".to_owned());
    }
    let root = dir.canonicalize().map_err(|e| e.to_string())?;
    let full = root.join(rel).canonicalize().map_err(|e| e.to_string())?;
    if full.starts_with(&root) {
        Ok(full)
    } else {
        Err("caminho fora do projeto".to_owned())
    }
}

/// A new file has no diff in git's eyes yet; this shows it as all added.
fn added_file_diff(path: &str, text: &str) -> String {
    let n = text.lines().count();
    let mut out = format!("--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{n} @@\n");
    for line in text.lines() {
        out.push('+');
        out.push_str(line);
        out.push('\n');
    }
    out
}

fn diff_of(dir: &Path, path: &str, untracked: bool) -> Result<String, String> {
    let mut text = if untracked {
        let bytes = std::fs::read(inside(dir, path)?).map_err(|e| e.to_string())?;
        match String::from_utf8(bytes) {
            Ok(t) => added_file_diff(path, &t),
            Err(_) => return Ok("Arquivo binário.".to_owned()),
        }
    } else {
        // Against HEAD so staged and unstaged edits show together; a repo with no commit yet
        // has no HEAD, and its changes are whatever is not in the index.
        let out = git_bytes(dir, &["diff", "--no-color", "HEAD", "--", path], &[])
            .or_else(|_| git_bytes(dir, &["diff", "--no-color", "--", path], &[]))?;
        String::from_utf8_lossy(&out).into_owned()
    };
    if text.len() > DIFF_MAX {
        let mut cut = DIFF_MAX;
        while !text.is_char_boundary(cut) {
            cut -= 1;
        }
        text.truncate(cut);
        text.push_str("\n… diff cortado");
    }
    Ok(text)
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

/// The folder a Código conversation works in: its worktree, or the project itself.
#[tauri::command]
pub fn ws_dir(store: State<'_, Store>, id: String) -> Option<String> {
    store.code_of(&id).map(|c| c.worktree.unwrap_or(c.project))
}

#[tauri::command]
pub async fn ws_files(dir: String) -> Result<Vec<String>, String> {
    blocking(move || Ok(list_files(Path::new(&dir)))).await
}

#[tauri::command]
pub async fn ws_status(dir: String) -> Result<Vec<Change>, String> {
    blocking(move || {
        git_bytes(
            Path::new(&dir),
            &["status", "--porcelain=v1", "-z", "-uall"],
            &[],
        )
        .map(|raw| parse_status(&raw))
    })
    .await
}

#[tauri::command]
pub async fn ws_diff(dir: String, path: String, untracked: bool) -> Result<String, String> {
    blocking(move || diff_of(Path::new(&dir), &path, untracked)).await
}

#[tauri::command]
pub async fn ws_stat(dir: String, path: String) -> Result<u64, String> {
    blocking(move || {
        std::fs::metadata(inside(Path::new(&dir), &path)?)
            .map(|m| m.len())
            .map_err(|e| e.to_string())
    })
    .await
}

/// The file's bytes as base64, the shape attachments already travel in (see `attach.rs`).
#[tauri::command]
pub async fn ws_read(dir: String, path: String) -> Result<String, String> {
    blocking(move || {
        let full = inside(Path::new(&dir), &path)?;
        let size = std::fs::metadata(&full).map_err(|e| e.to_string())?.len();
        if size > MENTION_MAX {
            return Err(format!("{path} passa de {} KB", MENTION_MAX / 1024));
        }
        std::fs::read(&full)
            .map(|b| STANDARD.encode(b))
            .map_err(|e| e.to_string())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_kinds_and_renames() {
        let raw = b" M src/a.rs\0A  new.txt\0?? loose.txt\0R  moved.txt\0old.txt\0 D gone.txt\0UU both.txt\0";
        let c = parse_status(raw);
        let got: Vec<_> = c
            .iter()
            .map(|c| (c.path.as_str(), c.kind.as_str(), c.staged))
            .collect();
        assert_eq!(
            got,
            [
                ("src/a.rs", "M", false),
                ("new.txt", "A", true),
                ("loose.txt", "?", false),
                ("moved.txt", "R", true),
                ("gone.txt", "D", false),
                ("both.txt", "U", true),
            ]
        );
    }

    #[test]
    fn paths_cannot_leave_the_project() {
        let tmp = std::env::temp_dir().join(format!("facet-ws-{}", crate::store::short_id()));
        std::fs::create_dir_all(tmp.join("sub")).unwrap();
        std::fs::write(tmp.join("sub/a.txt"), "x").unwrap();
        assert!(inside(&tmp, "sub/a.txt").is_ok());
        assert!(inside(&tmp, "../sub/a.txt").is_err());
        assert!(inside(&tmp, "sub/../../x").is_err());
        assert!(inside(&tmp, tmp.join("sub/a.txt").to_str().unwrap()).is_err());
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn new_file_diff_is_all_added() {
        let d = added_file_diff("a.txt", "um\ndois\n");
        assert!(d.contains("@@ -0,0 +1,2 @@\n+um\n+dois\n"));
    }
}
