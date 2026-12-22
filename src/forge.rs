//! After the commit: push, pull request and its CI checks, from the Changes tab. Everything goes
//! through the user's own `git` and `gh`, with the login they already have; Facet reads no token.
//! Nothing here talks to a model: a failed check's log only reaches one if the user sends it.

use std::path::Path;
use std::process::{Command, Stdio};

use serde::Serialize;
use serde_json::Value;
use tauri::State;

use crate::setup::Setups;
use crate::store::Store;
use crate::workspace::{blocking, git_bytes, known_dir, user_git};

/// A pull request lists its commits; past this many the list says nothing.
const MAX_COMMITS: &str = "50";
/// The end of a failed log is where the error is, and the user pays for every line they send.
const LOG_LINES: usize = 80;
const LOG_CHARS: usize = 6000;

/// Where the branch stands against its remote, from local refs only (no network).
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Sync {
    /// `None` with a detached HEAD: there is nothing to push then.
    pub branch: Option<String>,
    pub remote: Option<String>,
    /// Commits the remote does not have yet.
    pub ahead: u32,
    /// The remote's default branch, when it is known.
    pub base: Option<String>,
    /// Subjects of the commits since `base`, oldest first.
    pub commits: Vec<String>,
}

fn line(dir: &Path, args: &[&str]) -> Option<String> {
    let out = git_bytes(dir, args, &[]).ok()?;
    let s = String::from_utf8_lossy(&out).trim().to_owned();
    (!s.is_empty()).then_some(s)
}

fn has_ref(dir: &Path, name: &str) -> bool {
    git_bytes(dir, &["rev-parse", "--verify", "-q", name], &[]).is_ok()
}

/// The branch checked out, `None` with a detached HEAD. The full ref, not `--short`: that one
/// answers `heads/x` when a tag has the same name.
fn current_branch(dir: &Path) -> Option<String> {
    line(dir, &["symbolic-ref", "-q", "HEAD"])?
        .strip_prefix("refs/heads/")
        .map(str::to_owned)
}

/// Where git itself would push the branch (in a fork, often not the remote it follows), else
/// `origin`, else the first one.
fn remote_of(dir: &Path, branch: &str) -> Option<String> {
    let all = line(dir, &["remote"])?;
    // The name becomes a git argument: one that reads as an option is left alone.
    let names: Vec<&str> = all.lines().filter(|n| !n.starts_with('-')).collect();
    [
        format!("branch.{branch}.pushRemote"),
        "remote.pushDefault".to_owned(),
        format!("branch.{branch}.remote"),
    ]
    .iter()
    .filter_map(|key| line(dir, &["config", "--get", key]))
    .find(|r| names.contains(&r.as_str()))
    .or_else(|| {
        names
            .iter()
            .find(|n| **n == "origin")
            .or(names.first())
            .map(|n| (*n).to_owned())
    })
}

fn sync_of(dir: &Path) -> Sync {
    let Some(branch) = current_branch(dir) else {
        return Sync::default();
    };
    let remote = remote_of(dir, &branch).filter(|_| has_ref(dir, "HEAD"));
    let Some(remote) = remote else {
        return Sync {
            branch: Some(branch),
            ..Sync::default()
        };
    };
    // Its own branch on the remote, not the upstream: a branch cut from `origin/main` may follow
    // `origin/main`, and a push still goes to a branch with its own name.
    let own = format!("refs/remotes/{remote}/{branch}");
    let ahead = if has_ref(dir, &own) {
        line(dir, &["rev-list", "--count", &format!("{own}..HEAD")])
    } else {
        let not = format!("--remotes={remote}");
        line(dir, &["rev-list", "--count", "HEAD", "--not", &not])
    }
    .and_then(|n| n.parse().ok())
    .unwrap_or(0);
    let head = format!("refs/remotes/{remote}/HEAD");
    let base = line(dir, &["symbolic-ref", "--short", "-q", &head])
        .and_then(|b| b.strip_prefix(&format!("{remote}/")).map(str::to_owned))
        // `origin/HEAD` only exists in a clone; a repo pushed from here has none.
        .or_else(|| {
            ["main", "master"]
                .into_iter()
                .find(|b| has_ref(dir, &format!("refs/remotes/{remote}/{b}")))
                .map(str::to_owned)
        });
    let commits = base
        .as_ref()
        .and_then(|b| {
            let range = format!("refs/remotes/{remote}/{b}..HEAD");
            line(
                dir,
                &["log", "--format=%s", "--reverse", "-n", MAX_COMMITS, &range],
            )
        })
        .map(|l| l.lines().map(str::to_owned).collect())
        .unwrap_or_default();
    Sync {
        branch: Some(branch),
        remote: Some(remote),
        ahead,
        base,
        commits,
    }
}

/// Pushes the branch to one with its own name, and follows it. The repo's `pre-push` hook runs,
/// like the commit's: this is the user pushing by hand. Never forced.
fn push(dir: &Path) -> Result<(), String> {
    let branch = current_branch(dir).ok_or("no branch is checked out here")?;
    let remote = remote_of(dir, &branch).ok_or("this repository has no remote")?;
    let out = user_git(dir)
        .args(["push", "-q", "-u", "--", &remote, "HEAD"])
        // Without a terminal, a password prompt would wait forever.
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("could not run git ({e}). Is it installed and on PATH?"))?;
    if out.status.success() {
        return Ok(());
    }
    let both = [out.stderr, out.stdout].concat();
    Err(String::from_utf8_lossy(&both).trim().to_owned())
}

/// Runs `gh` in `dir`: its stdout, or what it said went wrong. `None` when it is not installed.
fn gh(dir: &Path, args: &[&str]) -> Option<Result<String, String>> {
    let mut cmd = Command::new(crate::agents::resolve("gh")?);
    cmd.args(args)
        .current_dir(dir)
        .stdin(Stdio::null())
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("NO_COLOR", "1")
        // `gh` runs git itself; same reason as in `workspace::git_command`.
        .env("GIT_CONFIG_COUNT", "1")
        .env("GIT_CONFIG_KEY_0", "core.fsmonitor")
        .env("GIT_CONFIG_VALUE_0", "false");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    }
    Some(match cmd.output() {
        Ok(o) if o.status.success() => Ok(String::from_utf8_lossy(&o.stdout).into_owned()),
        Ok(o) => Err(String::from_utf8_lossy(&o.stderr).trim().to_owned()),
        Err(e) => Err(format!("could not run gh ({e})")),
    })
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Check {
    pub name: String,
    /// `passed`, `failed` or `running`.
    pub state: &'static str,
    pub url: String,
    /// The GitHub Actions job, whose log can be read. Other services only have the link.
    pub job: Option<u64>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Pr {
    pub number: u64,
    pub title: String,
    pub url: String,
    /// `OPEN`, `MERGED` or `CLOSED`.
    pub state: String,
    pub draft: bool,
    pub checks: Vec<Check>,
}

/// `available` is false without `gh` or a GitHub remote: there is no pull request to offer.
#[derive(Serialize, Debug, PartialEq)]
pub struct PrState {
    pub available: bool,
    pub pr: Option<Pr>,
}

fn job_of(url: &str) -> Option<u64> {
    let (run, job) = url.split_once("/job/")?;
    if !run.contains("/actions/runs/") {
        return None;
    }
    let digits: String = job.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

/// One entry of `statusCheckRollup`: an Actions-style check run, or an old commit status.
fn check(v: &Value) -> Option<Check> {
    let s = |k: &str| v[k].as_str().unwrap_or("");
    let (name, url, state) = if s("__typename") == "StatusContext" {
        let state = match s("state") {
            "SUCCESS" => "passed",
            "PENDING" | "EXPECTED" => "running",
            _ => "failed",
        };
        (s("context"), s("targetUrl"), state)
    } else {
        let state = match (s("status"), s("conclusion")) {
            ("COMPLETED", "SUCCESS" | "NEUTRAL" | "SKIPPED") => "passed",
            ("COMPLETED", _) => "failed",
            _ => "running",
        };
        (s("name"), s("detailsUrl"), state)
    };
    (!name.is_empty()).then(|| Check {
        name: name.to_owned(),
        state,
        url: url.to_owned(),
        job: job_of(url),
    })
}

fn parse_pr(json: &str) -> Result<Pr, String> {
    let v: Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let s = |k: &str| v[k].as_str().unwrap_or("").to_owned();
    Ok(Pr {
        number: v["number"].as_u64().ok_or("unexpected answer from gh")?,
        title: s("title"),
        url: s("url"),
        state: s("state"),
        draft: v["isDraft"] == true,
        checks: v["statusCheckRollup"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(check)
            .collect(),
    })
}

fn pr_state(answer: Option<Result<String, String>>) -> Result<PrState, String> {
    let none = |available| {
        Ok(PrState {
            available,
            pr: None,
        })
    };
    match answer {
        None => none(false),
        Some(Ok(json)) => Ok(PrState {
            available: true,
            pr: Some(parse_pr(&json)?),
        }),
        Some(Err(e)) if e.contains("no pull requests found") => none(true),
        Some(Err(e)) if e.contains("known GitHub host") || e.contains("no git remotes") => {
            none(false)
        }
        // Not logged in, offline: the user can act on it, so it is shown.
        Some(Err(e)) => Err(e),
    }
}

/// Drops ANSI colours (`ESC [ ... letter`).
fn plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            out.push(c);
        } else if chars.next() == Some('[') {
            chars.by_ref().find(char::is_ascii_alphabetic);
        }
    }
    out
}

/// The end of a `gh run view --log-failed`, whose lines are `job<TAB>step<TAB>time text`.
fn log_tail(raw: &str) -> String {
    let lines: Vec<String> = raw
        .lines()
        .map(|l| {
            let text = l.splitn(3, '\t').last().unwrap_or(l);
            let text = text.trim_start_matches('\u{feff}');
            let text = match text.split_once(' ') {
                Some((t, rest)) if t.ends_with('Z') && t.contains('T') && t.len() > 19 => rest,
                _ => text,
            };
            plain(text).trim_end().to_owned()
        })
        .collect();
    let text = lines[lines.len().saturating_sub(LOG_LINES)..].join("\n");
    let mut cut = text.len().saturating_sub(LOG_CHARS);
    while !text.is_char_boundary(cut) {
        cut += 1;
    }
    text[cut..].trim().to_owned()
}

#[tauri::command]
pub async fn ws_sync(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
) -> Result<Sync, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || Ok(sync_of(Path::new(&dir)))).await
}

#[tauri::command]
pub async fn ws_push(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
) -> Result<(), String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || push(Path::new(&dir))).await
}

/// The pull request of the branch checked out in `dir`, with its checks.
#[tauri::command]
pub async fn ws_pr(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
) -> Result<PrState, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || {
        pr_state(gh(
            Path::new(&dir),
            &[
                "pr",
                "view",
                "--json",
                "number,title,url,state,isDraft,statusCheckRollup",
            ],
        ))
    })
    .await
}

/// Pushes what is missing and opens the pull request; returns its link.
#[tauri::command]
pub async fn ws_pr_create(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
    title: String,
    body: String,
    draft: bool,
) -> Result<String, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || {
        let title = title.trim();
        if title.is_empty() {
            return Err("empty title".to_owned());
        }
        let dir = Path::new(&dir);
        push(dir)?;
        // `--x=value`: a title that starts with a dash must not read as an option.
        let (title, body) = (format!("--title={title}"), format!("--body={body}"));
        let mut args = vec!["pr", "create", &title, &body];
        if draft {
            args.push("--draft");
        }
        let out = gh(dir, &args)
            .ok_or("gh is not installed")?
            // The push button is gone by now, so the message says why.
            .map_err(|e| format!("The branch was pushed, but gh failed: {e}"))?;
        Ok(out.lines().last().unwrap_or("").trim().to_owned())
    })
    .await
}

#[tauri::command]
pub async fn ws_check_log(
    store: State<'_, Store>,
    setups: State<'_, Setups>,
    dir: String,
    job: u64,
) -> Result<String, String> {
    known_dir(&store, &setups, &dir)?;
    blocking(move || {
        let job = job.to_string();
        let args = ["run", "view", "--job", &job, "--log-failed"];
        let raw = gh(Path::new(&dir), &args).ok_or("gh is not installed")??;
        let log = log_tail(&raw);
        if log.is_empty() {
            return Err("the log is empty".to_owned());
        }
        Ok(log)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn push_sends_the_branch_and_sync_counts_what_is_left() {
        let tmp = std::env::temp_dir().join(format!("facet-push-{}", crate::store::short_id()));
        let repo = tmp.join("repo");
        std::fs::create_dir_all(&repo).unwrap();
        let g = |args: &[&str]| git_bytes(&repo, args, &[]).unwrap();
        g(&["init", "-q", "--bare", "../remote.git"]);
        g(&["init", "-q"]);
        g(&["symbolic-ref", "HEAD", "refs/heads/main"]);
        g(&["config", "user.name", "t"]);
        g(&["config", "user.email", "t@t"]);
        assert_eq!(sync_of(&repo).remote, None, "no commits, no remote");
        assert!(push(&repo).is_err());
        g(&["remote", "add", "origin", "../remote.git"]);
        g(&["commit", "-q", "--allow-empty", "-m", "first"]);
        assert_eq!(sync_of(&repo).ahead, 1, "nothing on the remote yet");
        push(&repo).unwrap();
        let s = sync_of(&repo);
        assert_eq!((s.ahead, s.base.as_deref()), (0, Some("main")));

        // Follows origin/main, as `git switch -c x origin/main` sets up: the push must not go there.
        g(&["checkout", "-q", "-b", "feat/x", "--track", "origin/main"]);
        g(&["commit", "-q", "--allow-empty", "-m", "two"]);
        g(&["commit", "-q", "--allow-empty", "-m", "three"]);
        let s = sync_of(&repo);
        assert_eq!(s.ahead, 2);
        assert_eq!(s.commits, ["two", "three"]);
        push(&repo).unwrap();
        assert_eq!(sync_of(&repo).ahead, 0);
        assert!(has_ref(&repo, "refs/remotes/origin/feat/x"));
        assert_eq!(
            line(&repo, &["rev-list", "--count", "origin/main"]).as_deref(),
            Some("1")
        );

        // A fork: the branch follows one remote and is pushed to another. A tag with the
        // branch's name must not change what it is called.
        g(&["remote", "add", "fork", "../remote.git"]);
        g(&["config", "remote.pushDefault", "fork"]);
        g(&["tag", "feat/x"]);
        let s = sync_of(&repo);
        assert_eq!(s.remote.as_deref(), Some("fork"));
        assert_eq!(s.branch.as_deref(), Some("feat/x"));

        g(&["checkout", "-q", "--detach"]);
        assert_eq!(sync_of(&repo), Sync::default());
        assert!(push(&repo).is_err());
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn a_pull_request_and_its_checks_are_read() {
        // Shapes from `gh pr view` (gh 2.x) on this repository.
        let pr = parse_pr(
            r#"{"number":88,"title":"fix: x","url":"https://github.com/o/r/pull/88","state":"OPEN","isDraft":false,"statusCheckRollup":[
            {"__typename":"CheckRun","status":"COMPLETED","conclusion":"FAILURE","name":"check","detailsUrl":"https://github.com/o/r/actions/runs/5/job/155333380460"},
            {"__typename":"CheckRun","status":"IN_PROGRESS","conclusion":"","name":"slow","detailsUrl":"https://github.com/o/r/actions/runs/5/job/7"},
            {"__typename":"CheckRun","status":"COMPLETED","conclusion":"SKIPPED","name":"skipped","detailsUrl":"https://vercel.com/github"},
            {"__typename":"StatusContext","state":"SUCCESS","context":"Vercel","targetUrl":"https://vercel.com/x"}]}"#,
        )
        .unwrap();
        let got: Vec<_> = pr
            .checks
            .iter()
            .map(|c| (c.name.as_str(), c.state, c.job))
            .collect();
        assert_eq!(
            got,
            [
                ("check", "failed", Some(155_333_380_460)),
                ("slow", "running", Some(7)),
                ("skipped", "passed", None),
                ("Vercel", "passed", None),
            ]
        );
    }

    #[test]
    fn gh_errors_tell_no_pull_request_from_no_github() {
        let err = |m: &str| pr_state(Some(Err(m.to_owned())));
        let state = |available| PrState {
            available,
            pr: None,
        };
        assert_eq!(
            err("no pull requests found for branch \"x\""),
            Ok(state(true))
        );
        assert_eq!(err("no git remotes found"), Ok(state(false)));
        assert_eq!(
            err(
                "none of the git remotes configured for this repository point to a known GitHub host."
            ),
            Ok(state(false))
        );
        assert_eq!(pr_state(None), Ok(state(false)));
        assert!(err("To get started with GitHub CLI, please run:  gh auth login").is_err());
    }

    #[test]
    fn the_log_keeps_its_end_without_prefixes_or_colours() {
        let raw = "check\ttest\t\u{feff}2026-12-18T17:43:51.1234567Z \u{1b}[31merror\u{1b}[0m: boom\ncheck\ttest\t2026-12-18T17:43:52.1234567Z   at x\n";
        assert_eq!(log_tail(raw), "error: boom\n  at x");
        let long = "a\tb\tção\n".repeat(500);
        assert_eq!(log_tail(&long).lines().count(), LOG_LINES);
        assert!(log_tail(&"é".repeat(9000)).len() <= LOG_CHARS);
    }
}
