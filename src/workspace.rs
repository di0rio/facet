//! Código mode's side panel and `@` picker: the project's files and what changed in them.
//! Reads, except `ws_commit`, which the user runs by hand from the Changes tab. Nothing here
//! talks to a model, so it costs no tokens.

use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use tauri::State;

use crate::setup::Setups;
use crate::store::Store;

/// A huge monorepo would otherwise freeze the tree; the picker still finds the first ones.
const MAX_FILES: usize = 20_000;
/// What `@` may attach. Bigger files are refused up front: they would eat the context.
pub const MENTION_MAX: u64 = 100 * 1024;
const DIFF_MAX: usize = 200 * 1024;
/// Folders nobody wants in a tree when there is no `.gitignore` to say so.
const SKIP_DIRS: [&str; 5] = [".git", "node_modules", "target", "__pycache__", ".venv"];

/// A git command for `dir`. The repo is untrusted (it may be a download), and its own
/// `.git/config` would otherwise make git run programs: `core.fsmonitor` on any status, a hook
/// on `worktree add`. Both are switched off here, so every git call Facet makes goes through it.
pub fn git_command(dir: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.args([
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.hooksPath=/dev/null",
    ])
    .arg("-C")
    .arg(dir)
    .env("GIT_LITERAL_PATHSPECS", "1")
    // `status` would take the index lock to save its cache, and the agent's own commit, running at
    // the same time, would fail on it.
    .env("GIT_OPTIONAL_LOCKS", "0");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    }
    cmd
}

/// Runs git in `dir` and returns its raw stdout. Arguments go straight to the process, never
/// through a shell, and pathspecs are taken literally so a file name cannot act as a pattern.
pub fn git_bytes(dir: &Path, args: &[&str], env: &[(&str, &OsStr)]) -> Result<Vec<u8>, String> {
    let mut cmd = git_command(dir);
    cmd.args(args);
    for (k, v) in env {
        cmd.env(k, v);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("could not run git ({e}). Is it installed and on PATH?"))?;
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
        return Err("path outside the project".to_owned());
    }
    let root = dir.canonicalize().map_err(|e| e.to_string())?;
    let full = root.join(rel).canonicalize().map_err(|e| e.to_string())?;
    if full.starts_with(&root) {
        Ok(full)
    } else {
        Err("path outside the project".to_owned())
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
            Err(_) => return Ok("Binary file.".to_owned()),
        }
    } else {
        // Against HEAD so staged and unstaged edits show together; a repo with no commit yet
        // has no HEAD, and its changes are whatever is not in the index.
        let out = git_bytes(
            dir,
            &[
                "diff",
                "--no-color",
                "--no-ext-diff",
                "--no-textconv",
                "HEAD",
                "--",
                path,
            ],
            &[],
        )
        .or_else(|_| {
            git_bytes(
                dir,
                &[
                    "diff",
                    "--no-color",
                    "--no-ext-diff",
                    "--no-textconv",
                    "--",
                    path,
                ],
                &[],
            )
        })?;
        String::from_utf8_lossy(&out).into_owned()
    };
    if text.len() > DIFF_MAX {
        let mut cut = DIFF_MAX;
        while !text.is_char_boundary(cut) {
            cut -= 1;
        }
        text.truncate(cut);
        text.push_str("\n… diff truncated");
    }
    Ok(text)
}

pub async fn blocking<T: Send + 'static>(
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

/// The webview names the folder, so it is checked here: only a folder the user trusted or a
/// project or worktree that a Código conversation recorded may be read, or a compromised page
/// could read any file. Trusted folders count so a folder just picked lists its files for `@`.
pub fn known_dir(store: &Store, setups: &Setups, dir: &str) -> Result<(), String> {
    let want = Path::new(dir).canonicalize().map_err(|e| e.to_string())?;
    if store
        .code_dirs()
        .into_iter()
        .chain(setups.trusted_projects())
        .any(|d| Path::new(&d).canonicalize().is_ok_and(|c| c == want))
    {
        Ok(())
    } else {
        Err("not a project folder".to_owned())
    }
}

#[tauri::command]
pub async fn ws_files(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
) -> Result<Vec<String>, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || Ok(list_files(Path::new(&dir)))).await
}

/// Where projects keep their icon, best first.
const ICONS: [&str; 24] = [
    "icons/icon.png",
    "src-tauri/icons/icon.png",
    "app/icon.svg",
    "app/icon.png",
    "src/app/icon.svg",
    "src/app/icon.png",
    "public/favicon.svg",
    "public/icon.svg",
    "public/logo.svg",
    "public/apple-touch-icon.png",
    "public/icon.png",
    "public/logo.png",
    "public/favicon.png",
    "public/favicon.ico",
    "app/favicon.ico",
    "src/app/favicon.ico",
    "static/favicon.svg",
    "static/favicon.png",
    "assets/icon.png",
    "assets/logo.svg",
    "favicon.svg",
    "favicon.ico",
    "logo.svg",
    "logo.png",
];
const ICON_MAX: u64 = 512 * 1024;

/// The project's own icon as a `data:` URL.
fn icon_of(dir: &Path) -> Option<String> {
    let root = dir.canonicalize().ok()?;
    ICONS.iter().find_map(|rel| {
        // Resolved first: a link in a downloaded repository may point outside of it.
        let path = root.join(rel).canonicalize().ok()?;
        let meta = path.metadata().ok()?;
        if !path.starts_with(&root) || !meta.is_file() || meta.len() > ICON_MAX {
            return None;
        }
        let mime = match Path::new(rel).extension()?.to_str()? {
            "svg" => "image/svg+xml",
            "ico" => "image/x-icon",
            _ => "image/png",
        };
        let bytes = std::fs::read(path).ok()?;
        Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
    })
}

#[tauri::command]
pub async fn project_icon(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
) -> Result<Option<String>, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || Ok(icon_of(Path::new(&dir)))).await
}

/// The branch checked out in `dir`, or the short commit when HEAD is detached. `None` outside git.
fn branch_of(dir: &Path) -> Option<String> {
    // symbolic-ref first: it also names the branch of a repository with no commits yet.
    let head = git_bytes(dir, &["symbolic-ref", "--short", "-q", "HEAD"], &[])
        .or_else(|_| git_bytes(dir, &["rev-parse", "--short", "HEAD"], &[]))
        .ok()?;
    let head = String::from_utf8_lossy(&head).trim().to_owned();
    (!head.is_empty()).then_some(head)
}

#[tauri::command]
pub async fn ws_branch(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
) -> Result<Option<String>, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || Ok(branch_of(Path::new(&dir)))).await
}

#[tauri::command]
pub async fn ws_status(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
) -> Result<Vec<Change>, String> {
    known_dir(&store, &setups, &dir)?;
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
pub async fn ws_diff(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
    path: String,
    untracked: bool,
) -> Result<String, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || diff_of(Path::new(&dir), &path, untracked)).await
}

#[tauri::command]
pub async fn ws_stat(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
    path: String,
) -> Result<u64, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || {
        std::fs::metadata(inside(Path::new(&dir), &path)?)
            .map(|m| m.len())
            .map_err(|e| e.to_string())
    })
    .await
}

/// git for what the user does by hand (commit, push), in a folder a Código conversation already
/// works in. Unlike `git_command`, the repo's hooks run (husky, pre-commit): its checks must not
/// be skipped.
pub fn user_git(dir: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.args(["-c", "core.fsmonitor=false", "-C"]).arg(dir);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    }
    cmd
}

/// Stages everything and commits it with the user's message; returns the new short hash.
fn commit_all(dir: &Path, message: &str) -> Result<String, String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("empty commit message".to_owned());
    }
    git_bytes(dir, &["add", "-A"], &[])?;
    let out = user_git(dir)
        .args(["commit", "-q", "-m", message])
        .output()
        .map_err(|e| format!("could not run git ({e}). Is it installed and on PATH?"))?;
    if !out.status.success() {
        // A hook prints its reason on stdout as often as on stderr.
        let both = [out.stderr, out.stdout].concat();
        return Err(String::from_utf8_lossy(&both).trim().to_owned());
    }
    let hash = git_bytes(dir, &["rev-parse", "--short", "HEAD"], &[])?;
    Ok(String::from_utf8_lossy(&hash).trim().to_owned())
}

#[tauri::command]
pub async fn ws_commit(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
    message: String,
) -> Result<String, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || commit_all(Path::new(&dir), &message)).await
}

/// Editors Facet can open a folder in, by the command their installer puts on PATH.
const EDITORS: [&str; 3] = ["code", "cursor", "zed"];

/// The installed ones, in that order.
#[tauri::command]
pub fn editors() -> Vec<&'static str> {
    EDITORS
        .into_iter()
        .filter(|e| crate::agents::resolve(e).is_some())
        .collect()
}

#[tauri::command]
pub fn open_in_editor(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
    editor: String,
) -> Result<(), String> {
    known_dir(&store, &setups, &dir)?;
    // Only a name from the list: the webview must not pick the program to run.
    let name = EDITORS
        .into_iter()
        .find(|e| *e == editor)
        .ok_or("unknown editor")?;
    let bin = crate::agents::resolve(name).ok_or("editor not found")?;
    let mut cmd = Command::new(bin);
    cmd.arg(&dir);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    }
    // Not waited on: the editor lives on after this returns.
    cmd.spawn().map(drop).map_err(|e| e.to_string())
}

/// The file's bytes as base64, the shape attachments already travel in (see `attach.rs`).
#[tauri::command]
pub async fn ws_read(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
    path: String,
) -> Result<String, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || {
        let full = inside(Path::new(&dir), &path)?;
        let size = std::fs::metadata(&full).map_err(|e| e.to_string())?.len();
        if size > MENTION_MAX {
            return Err(format!("{path} is over {} KB", MENTION_MAX / 1024));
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
    fn commit_all_stages_new_files_and_rejects_empty_messages() {
        let d = std::env::temp_dir().join(format!("facet-commit-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let git = |args: &[&str]| git_bytes(&d, args, &[]).unwrap();
        git(&["init", "-q"]);
        git(&["config", "user.email", "t@example.com"]);
        git(&["config", "user.name", "t"]);
        std::fs::write(d.join("a.txt"), "hi").unwrap();
        assert!(commit_all(&d, "  ").is_err());
        let hash = commit_all(&d, "add a").unwrap();
        assert!(!hash.is_empty());
        assert!(git(&["status", "--porcelain"]).is_empty());
        // Nothing left to commit is git's own error, passed through.
        assert!(commit_all(&d, "again").is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn project_icon_stays_inside_the_project() {
        let tmp = std::env::temp_dir().join(format!("facet-icon-{}", crate::store::short_id()));
        let dir = tmp.join("p");
        std::fs::create_dir_all(dir.join("public")).unwrap();
        assert_eq!(icon_of(&dir), None);
        std::fs::write(dir.join("logo.svg"), "<svg/>").unwrap();
        let logo = icon_of(&dir).unwrap();
        assert!(logo.starts_with("data:image/svg+xml;base64,"));
        // A better place wins, unless it is a link to a file outside.
        #[cfg(unix)]
        {
            std::fs::write(tmp.join("secret"), "x").unwrap();
            std::os::unix::fs::symlink(tmp.join("secret"), dir.join("public/icon.png")).unwrap();
            assert_eq!(icon_of(&dir).as_ref(), Some(&logo));
        }
        std::fs::write(dir.join("public/favicon.svg"), "<svg></svg>").unwrap();
        assert_ne!(icon_of(&dir).unwrap(), logo);
        let _ = std::fs::remove_dir_all(&tmp);
    }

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
    fn branch_is_read_from_head() {
        let tmp = std::env::temp_dir().join(format!("facet-branch-{}", crate::store::short_id()));
        std::fs::create_dir_all(&tmp).unwrap();
        assert_eq!(branch_of(&tmp), None);
        let git = |args: &[&str]| git_bytes(&tmp, args, &[]).unwrap();
        git(&["init", "-q"]);
        git(&["symbolic-ref", "HEAD", "refs/heads/feat/one"]);
        assert_eq!(branch_of(&tmp).as_deref(), Some("feat/one"), "no commits");
        git(&[
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "x",
        ]);
        git(&["checkout", "-q", "--detach"]);
        let sha = String::from_utf8(git(&["rev-parse", "HEAD"])).unwrap();
        assert!(sha.starts_with(&branch_of(&tmp).unwrap()), "detached");
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn repo_hooks_and_fsmonitor_do_not_run() {
        let tmp = std::env::temp_dir().join(format!("facet-hook-{}", crate::store::short_id()));
        std::fs::create_dir_all(tmp.join("repo/.git/hooks")).unwrap();
        let repo = tmp.join("repo");
        let g = |args: &[&str]| git_bytes(&repo, args, &[]).unwrap();
        g(&["init", "-q"]);
        g(&["config", "user.name", "t"]);
        g(&["config", "user.email", "t@t"]);
        std::fs::write(repo.join("a"), "1").unwrap();
        g(&["add", "."]);
        g(&["commit", "-q", "-m", "x"]);
        let mark = tmp.join("ran");
        let hook = format!(
            "#!/bin/sh\ntouch '{}'\n",
            mark.to_string_lossy().replace('\\', "/")
        );
        std::fs::write(repo.join(".git/hooks/post-checkout"), hook).unwrap();
        g(&[
            "config",
            "core.fsmonitor",
            &format!("touch '{}'", mark.to_string_lossy().replace('\\', "/")),
        ]);
        g(&["status"]);
        let wt = tmp.join("wt");
        g(&["worktree", "add", &wt.to_string_lossy(), "-b", "b"]);
        assert!(wt.join("a").exists());
        assert!(!mark.exists(), "a repo-configured program ran");
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn new_file_diff_is_all_added() {
        let d = added_file_diff("a.txt", "um\ndois\n");
        assert!(d.contains("@@ -0,0 +1,2 @@\n+um\n+dois\n"));
    }
}
