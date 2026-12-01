//! Código mode's "Voltar até aqui": before each user turn the working tree is saved as a git
//! commit, and a rewind puts the files back from it. Built on a private index file, so the
//! user's own index (what they staged) is never touched, and on `refs/facet/snapshots/*`, so
//! git's garbage collection keeps the commits. Nothing here talks to a model.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use crate::store::CodeInfo;
use crate::workspace::git_bytes;

fn text(bytes: Vec<u8>) -> String {
    String::from_utf8_lossy(&bytes).trim().to_owned()
}

fn toplevel(dir: &Path) -> Result<PathBuf, String> {
    let top = text(git_bytes(dir, &["rev-parse", "--show-toplevel"], &[])?);
    // git prints forward slashes; going through components gives Windows its own separators.
    Ok(PathBuf::from(top).components().collect())
}

fn names(bytes: &[u8]) -> impl Iterator<Item = String> + '_ {
    bytes
        .split(|&b| b == 0)
        .filter(|p| !p.is_empty())
        .map(|p| String::from_utf8_lossy(p).into_owned())
}

/// Saves everything that is not ignored (tracked, modified and untracked files) and returns the
/// commit's id. The index lives next to the repository's own so its stat cache survives between
/// turns: only changed files are hashed again.
pub fn take(dir: &Path) -> Result<String, String> {
    let top = toplevel(dir)?;
    let gitdir = PathBuf::from(text(git_bytes(
        &top,
        &["rev-parse", "--absolute-git-dir"],
        &[],
    )?));
    let index = gitdir.join("facet-snapshot-index");
    let env = [("GIT_INDEX_FILE", index.as_os_str())];
    if !index.exists() {
        // Start from HEAD so unchanged files are not read; a repo with no commit yet starts empty.
        let _ = git_bytes(&top, &["read-tree", "HEAD"], &env);
    }
    git_bytes(&top, &["add", "-A"], &env)?;
    let tree = text(git_bytes(&top, &["write-tree"], &env)?);
    // The identity is passed here so a machine with no git identity configured still works.
    let sha = text(git_bytes(
        &top,
        &[
            "-c",
            "user.name=Facet",
            "-c",
            "user.email=facet@localhost",
            "commit-tree",
            &tree,
            "-m",
            "facet snapshot",
        ],
        &[],
    )?);
    git_bytes(
        &top,
        &["update-ref", &format!("refs/facet/snapshots/{sha}"), &sha],
        &[],
    )?;
    Ok(sha)
}

fn is_sha(s: &str) -> bool {
    s.len() >= 40 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn delete_refs(dir: &Path, shas: &[String]) {
    for sha in shas.iter().filter(|s| is_sha(s)) {
        let name = format!("refs/facet/snapshots/{sha}");
        let _ = git_bytes(dir, &["update-ref", "-d", &name], &[]);
    }
}

/// Drops the refs of snapshots nobody can rewind to anymore, so git's garbage collection may
/// take what only they kept. In the background and best effort: a project that was moved or
/// deleted keeps them, which is no worse than before. The project's own folder works for a
/// worktree's snapshots too, since refs outside `HEAD` live in the shared repository.
pub fn forget(code: Option<CodeInfo>, shas: Vec<String>) {
    let Some(code) = code.filter(|_| !shas.is_empty()) else {
        return;
    };
    tokio::task::spawn_blocking(move || delete_refs(Path::new(&code.project), &shas));
}

/// Puts the files back as they were in snapshot `sha`: modified and deleted files return, and
/// files created since (not ignored ones) are removed. Ignored files are never touched, and the
/// user's index is left alone (`--worktree` only).
pub fn restore(dir: &Path, sha: &str) -> Result<(), String> {
    if !is_sha(sha) {
        return Err("invalid snapshot".to_owned());
    }
    let top = toplevel(dir)?;
    let kept: HashSet<String> = names(&git_bytes(
        &top,
        &["ls-tree", "-r", "--name-only", "-z", sha],
        &[],
    )?)
    .collect();
    git_bytes(
        &top,
        &["restore", "--source", sha, "--worktree", "--", "."],
        &[],
    )?;
    // Listed after the restore, so it follows the snapshot's `.gitignore`: with today's rules a
    // file ignored back then (a `.env`, never saved) that is no longer ignored looked "created"
    // and was deleted for good.
    let now = git_bytes(
        &top,
        &[
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
        ],
        &[],
    )?;
    let created: Vec<String> = names(&now).filter(|p| !kept.contains(p)).collect();
    for p in created {
        match std::fs::remove_file(top.join(&p)) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("could not remove {p}: {e}")),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn git(dir: &Path, args: &[&str]) -> String {
        text(git_bytes(dir, args, &[]).unwrap_or_else(|e| panic!("git {args:?}: {e}")))
    }

    #[test]
    fn rewind_restores_files_without_touching_the_index_or_ignored_files() {
        let dir = std::env::temp_dir().join(format!("facet-snap-{}", crate::store::short_id()));
        std::fs::create_dir_all(&dir).unwrap();
        git(&dir, &["init", "-q"]);
        git(&dir, &["config", "user.name", "t"]);
        git(&dir, &["config", "user.email", "t@t"]);
        let w = |f: &str, c: &str| std::fs::write(dir.join(f), c).unwrap();
        let r = |f: &str| std::fs::read_to_string(dir.join(f)).unwrap();
        w(".gitignore", "*.log\n");
        w("a.txt", "1");
        git(&dir, &["add", "."]);
        git(&dir, &["commit", "-q", "-m", "base"]);

        // State at the moment of the snapshot: a.txt edited, b.txt untracked.
        w("a.txt", "2");
        w("b.txt", "x");
        let sha = take(&dir).unwrap();
        assert_eq!(
            git(&dir, &["diff", "--cached", "--name-only"]),
            "",
            "index untouched"
        );

        // What the agent did afterwards.
        w("a.txt", "3");
        std::fs::remove_file(dir.join("b.txt")).unwrap();
        w("c.txt", "new");
        w("keep.log", "ignored");
        w("secret.log", "never saved");
        w(".gitignore", ""); // the agent stops ignoring *.log
        git(&dir, &["add", "c.txt"]); // even a staged new file goes away

        restore(&dir, &sha).unwrap();
        assert_eq!(r("a.txt"), "2");
        assert_eq!(r("b.txt"), "x");
        assert!(!dir.join("c.txt").exists(), "file created later is removed");
        assert_eq!(r("keep.log"), "ignored", "ignored files are never touched");
        assert_eq!(
            r("secret.log"),
            "never saved",
            "ignored when saved: kept, not deleted"
        );
        // Windows runners check out with core.autocrlf, so the restored file ends in \r\n.
        assert_eq!(r(".gitignore").trim_end(), "*.log");

        // A second snapshot reuses the private index and still sees the restored state.
        let again = take(&dir).unwrap();
        assert_eq!(
            git(&dir, &["rev-parse", &format!("{sha}^{{tree}}")]),
            git(&dir, &["rev-parse", &format!("{again}^{{tree}}")]),
        );
        assert!(restore(&dir, "not-a-sha").is_err());

        // Forgetting drops only the refs named, and ignores what is not a sha.
        w("a.txt", "4");
        let other = take(&dir).unwrap();
        let refs = || git(&dir, &["for-each-ref", "--format=%(refname)", "refs/facet"]);
        // `again` is a commit of its own when the clock ticked a second since `sha` (slow runners).
        delete_refs(&dir, &[sha.clone(), again.clone(), "HEAD".to_owned()]);
        assert_eq!(refs(), format!("refs/facet/snapshots/{other}"));
        git(&dir, &["rev-parse", "HEAD"]);
        std::fs::remove_dir_all(&dir).ok();
    }
}
