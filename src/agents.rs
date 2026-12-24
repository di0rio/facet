//! Agent setup: is each CLI installed, does it have a login, and the official login flows.
//! Facet never reads or stores credentials. It only checks that each CLI's own credential
//! file exists (without opening it) and runs the CLI's login so the CLI writes it itself.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    AuthMethod, AuthenticateRequest, ErrorCode, InitializeRequest, NewSessionRequest,
};
use agent_client_protocol::{Agent, Client};
use serde::Serialize;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Mutex, mpsc};

use crate::accounts::{self, Accounts};
use crate::acp;
use crate::tree::Tree;

/// Last output lines kept to explain a failed login.
const TAIL_LINES: usize = 5;

#[derive(Serialize)]
pub struct Status {
    pub installed: bool,
    pub logged_in: bool,
    pub install_cmd: String,
    pub login_hint: String,
}

/// Finds a CLI like a shell would: PATH first, then the folders their installers use. The
/// fallback matters because an app started before the install (or from a terminal opened
/// before it) never sees the PATH entry the installer added.
pub fn resolve(name: &str) -> Option<PathBuf> {
    // Windows runs `foo` as foo.exe, foo.cmd (npm shims)...: PATHEXT lists what counts.
    let exts: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
            .split(';')
            .filter(|e| !e.is_empty())
            .map(str::to_lowercase)
            .collect()
    } else {
        vec![String::new()]
    };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if let Some(h) = home() {
        dirs.extend([".grok/bin", ".bun/bin", ".local/bin", ".opencode/bin"].map(|d| h.join(d)));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local).join("agy").join("bin"));
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        dirs.push(PathBuf::from(appdata).join("npm"));
    }
    dirs.iter().find_map(|dir| {
        exts.iter()
            .map(|ext| dir.join(format!("{name}{ext}")))
            .find(|p| p.is_file())
    })
}

pub(crate) fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Signed in without the usual credential file: a key or a cloud provider in the environment, or
/// the CLI's home moved by its own variable. The CLIs inherit all of it from Facet, and the UI
/// refuses to send for an agent with no login.
fn env_login(agent: &str, var: impl Fn(&str) -> Option<std::ffi::OsString>) -> bool {
    let (home, keys): (&str, &[&str]) = match agent {
        "claude" => (
            "CLAUDE_CONFIG_DIR",
            &[
                "ANTHROPIC_API_KEY",
                "ANTHROPIC_AUTH_TOKEN",
                "CLAUDE_CODE_OAUTH_TOKEN",
                "CLAUDE_CODE_USE_BEDROCK",
                "CLAUDE_CODE_USE_VERTEX",
                "CLAUDE_CODE_USE_FOUNDRY",
            ],
        ),
        "codex" => ("CODEX_HOME", &["CODEX_API_KEY", "OPENAI_API_KEY"]),
        "grok" => ("GROK_HOME", &["XAI_API_KEY"]),
        _ => return false,
    };
    let set = |name: &str| var(name).filter(|v| !v.is_empty());
    keys.iter().any(|k| set(k).is_some())
        || set(home)
            .and_then(|d| accounts::credential(agent, Some(Path::new(&d))))
            .is_some_and(|c| c.exists())
}

fn status(agent: &str, home_dir: Option<&Path>) -> Result<Status, String> {
    let (bins, install_cmd, login_hint): (&[&str], &str, &str) = match agent {
        "claude" => (
            &["claude"],
            if cfg!(windows) {
                "irm https://claude.ai/install.ps1 | iex"
            } else {
                "curl -fsSL https://claude.ai/install.sh | bash"
            },
            "claude",
        ),
        // Antigravity keeps its login in the OS keyring, so there is no file to look for:
        // `logged_in` comes from a probe (see `agy_logged_in`). The non-Windows install
        // command follows the same URL pattern as the Windows one and is unverified.
        "gemini" => (
            &["agy"],
            if cfg!(windows) {
                "irm https://antigravity.google/cli/install.ps1 | iex"
            } else {
                "curl -fsSL https://antigravity.google/cli/install.sh | bash"
            },
            "agy acp --login",
        ),
        // `codex` runs the login; `codex-acp` is what the chat talks to.
        "codex" => (
            &["codex", "codex-acp"],
            "npm i -g @openai/codex @agentclientprotocol/codex-acp",
            "codex login",
        ),
        "grok" => (
            &["grok"],
            if cfg!(windows) {
                "irm https://x.ai/cli/install.ps1 | iex"
            } else {
                "curl -fsSL https://x.ai/cli/install.sh | bash"
            },
            "grok login",
        ),
        // Cursor's login file moves between systems, and OpenCode works without one (its free
        // models): `installed` is as much as can be said, and a missing login comes back from
        // the agent as "authentication required".
        "cursor" => (
            &["cursor-agent"],
            if cfg!(windows) {
                "irm 'https://cursor.com/install?win32=true' | iex"
            } else {
                "curl https://cursor.com/install -fsS | bash"
            },
            "cursor-agent login",
        ),
        "opencode" => (
            &["opencode"],
            if cfg!(windows) {
                "npm i -g opencode-ai"
            } else {
                "curl -fsSL https://opencode.ai/install | bash"
            },
            "opencode auth login",
        ),
        other => return Err(format!("unknown agent: {other}")),
    };
    let installed = bins.iter().all(|b| resolve(b).is_some());
    // macOS keeps Claude's login in the Keychain, so there is no file to look for; `claude`
    // handles its own login there, so installed is as much as can be said.
    let logged_in = installed
        && if matches!(agent, "cursor" | "opencode")
            || agent == "claude" && cfg!(target_os = "macos") && home_dir.is_none()
        {
            true
        } else {
            accounts::credential(agent, home_dir).is_some_and(|c| c.exists())
                || home_dir.is_none() && env_login(agent, |v| std::env::var_os(v))
        };
    Ok(Status {
        installed,
        logged_in,
        install_cmd: install_cmd.into(),
        login_hint: login_hint.into(),
    })
}

/// The version in the output of `<cli> --version`, which each CLI words its own way.
fn version_in(output: &str) -> Option<String> {
    output
        .split_whitespace()
        .map(|t| t.strip_prefix('v').unwrap_or(t))
        .find(|t| t.starts_with(|c: char| c.is_ascii_digit()) && t.contains('.'))
        .map(str::to_owned)
}

/// `None` whenever the CLI did not say: the UI never shows invented data.
async fn version_of(bin: &str) -> Option<String> {
    let path = resolve(bin)?;
    let argv = [path.to_string_lossy().into_owned(), "--version".to_owned()];
    // A Tree so that a timeout also kills what a .cmd shim started.
    let (mut tree, stdin, mut stdout) = Tree::spawn(&argv, &[]).ok()?;
    drop(stdin); // end of input, for a CLI that would wait on it
    let run = async {
        let mut out = Vec::new();
        stdout.read_to_end(&mut out).await.ok()?;
        tree.wait().await.ok()?.success().then_some(out)
    };
    let out = tokio::time::timeout(std::time::Duration::from_secs(10), run)
        .await
        .ok()??;
    version_in(&String::from_utf8_lossy(&out))
}

/// Installed CLI versions for Settings > Agents. Needs no login and sends nothing to a model.
#[tauri::command]
pub async fn agent_versions() -> BTreeMap<&'static str, Option<String>> {
    let (claude, codex, gemini, grok, cursor, opencode) = tokio::join!(
        version_of("claude"),
        version_of("codex"),
        version_of("agy"),
        version_of("grok"),
        version_of("cursor-agent"),
        version_of("opencode"),
    );
    BTreeMap::from([
        ("claude", claude),
        ("codex", codex),
        ("gemini", gemini),
        ("grok", grok),
        ("cursor", cursor),
        ("opencode", opencode),
    ])
}

/// Result of the last Antigravity login probe and when it ran.
/// Per account: its home folder, or "" for the principal.
static AGY_LOGIN: std::sync::Mutex<BTreeMap<String, (std::time::Instant, bool)>> =
    std::sync::Mutex::new(BTreeMap::new());
const AGY_TTL: std::time::Duration = std::time::Duration::from_secs(600);

/// Starts `agy acp`, opens a session in a temp folder and closes it: "authentication
/// required" means no login. Any other failure says nothing about the login, so it is not cached.
async fn agy_probe(home: Option<&Path>) -> Option<bool> {
    let extra = accounts::args("gemini", home);
    let mut args = vec!["agy", "acp"];
    args.extend(extra.iter().map(String::as_str));
    let (agent, _tree) = acp::launch(&args, &[]).ok()?;
    let run = Client
        .v1()
        .connect_with(agent, async move |cx: ConnectionTo<Agent>| {
            cx.send_request(InitializeRequest::new(ProtocolVersion::V1))
                .block_task()
                .await?;
            let r = cx
                .send_request(NewSessionRequest::new(std::env::temp_dir()))
                .block_task()
                .await;
            Ok(match r {
                Ok(_) => Some(true),
                Err(e) if e.code == ErrorCode::AuthRequired => Some(false),
                Err(_) => None,
            })
        });
    tokio::time::timeout(std::time::Duration::from_secs(25), run)
        .await
        .ok()?
        .ok()?
}

async fn agy_logged_in(force: bool, home: Option<&Path>) -> bool {
    let key = home
        .map(|h| h.to_string_lossy().into_owned())
        .unwrap_or_default();
    let cached = AGY_LOGIN.lock().expect("agy login lock").get(&key).copied();
    if let Some((at, ok)) = cached
        && !force
        && at.elapsed() < AGY_TTL
    {
        return ok;
    }
    match agy_probe(home).await {
        Some(ok) => {
            AGY_LOGIN
                .lock()
                .expect("agy login lock")
                .insert(key, (std::time::Instant::now(), ok));
            ok
        }
        None => cached.is_some_and(|(_, ok)| ok),
    }
}

#[tauri::command]
pub async fn agent_status(
    accounts: State<'_, Accounts>,
    agent: String,
    force: Option<bool>,
    account: Option<String>,
) -> Result<Status, String> {
    let home = accounts.dir(&agent, account.as_deref());
    let mut s = status(&agent, home.as_deref())?;
    if agent == "gemini" && s.installed {
        s.logged_in = agy_logged_in(force.unwrap_or(false), home.as_deref()).await;
    }
    Ok(s)
}

#[derive(Clone, Serialize)]
struct LoginEvent<'a> {
    agent: &'a str,
    /// "started" | "output" | "done" | "error"
    state: &'a str,
    text: Option<String>,
}

fn emit(app: &AppHandle, agent: &str, state: &str, text: Option<String>) {
    // Only fails if the window is gone, and then nobody is left to show it to.
    let _ = app.emit("login", LoginEvent { agent, state, text });
}

/// The one login in flight, if any.
#[derive(Default)]
pub struct Login(Mutex<Option<JoinHandle<()>>>);

#[tauri::command]
pub async fn agent_login(
    app: AppHandle,
    login: State<'_, Login>,
    accounts: State<'_, Accounts>,
    agent: String,
    device: Option<bool>,
    account: Option<String>,
) -> Result<(), String> {
    // Claude's own login is `claude auth login`; Facet runs it only to fill an extra
    // account's folder, since the principal's is done once in the terminal.
    if !matches!(agent.as_str(), "gemini" | "codex" | "grok" | "claude") {
        return Err("this agent signs in from its own terminal".into());
    }
    let home = accounts.dir(&agent, account.as_deref());
    if agent == "claude" && home.is_none() {
        return Err("Claude's main account signs in from its own terminal".into());
    }
    let mut slot = login.0.lock().await;
    if slot.is_some() {
        return Err("a sign-in is already in progress".into());
    }
    let device = device.unwrap_or(false);
    let handle = tauri::async_runtime::spawn(async move {
        emit(&app, &agent, "started", None);
        let env = accounts::env(&agent, home.as_deref());
        let result = match agent.as_str() {
            "claude" => cli_login(&app, &agent, &["claude", "auth", "login"], &env).await,
            "codex" => cli_login(&app, &agent, &["codex", "login"], &env).await,
            "grok" if device => {
                cli_login(&app, &agent, &["grok", "login", "--device-auth"], &env).await
            }
            "grok" => cli_login(&app, &agent, &["grok", "login"], &env).await,
            _ => gemini_login(&app, &agent, home.as_deref()).await,
        };
        let logged_in = if agent == "gemini" {
            agy_logged_in(true, home.as_deref()).await
        } else {
            status(&agent, home.as_deref()).is_ok_and(|s| s.logged_in)
        };
        match result {
            Ok(()) if logged_in => emit(&app, &agent, "done", None),
            Ok(()) => emit(
                &app,
                &agent,
                "error",
                Some("the sign-in finished, but the credential was not found".into()),
            ),
            Err(e) => emit(&app, &agent, "error", Some(e)),
        }
        // Free the slot; a cancel that got here first already took it.
        app.state::<Login>().0.lock().await.take();
    });
    *slot = Some(handle);
    Ok(())
}

#[tauri::command]
pub async fn agent_login_cancel(login: State<'_, Login>) -> Result<(), ()> {
    // Aborting drops the task, and with it the guard that kills the CLI's process tree.
    if let Some(task) = login.0.lock().await.take() {
        task.abort();
    }
    Ok(())
}

/// Kills the login CLI and whatever it started (the npm shim's node, the browser helper)
/// when the task ends or is cancelled.
struct KillTree(Option<u32>);

impl Drop for KillTree {
    fn drop(&mut self) {
        let Some(pid) = self.0 else { return };
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill")
                .args(["/T", "/F", "/PID", &pid.to_string()])
                .creation_flags(crate::claude::CREATE_NO_WINDOW)
                .output();
        }
        #[cfg(unix)]
        if let Some(pid) = rustix::process::Pid::from_raw(pid.cast_signed()) {
            let _ = rustix::process::kill_process_group(pid, rustix::process::Signal::KILL);
        }
    }
}

/// Runs `args` as a login CLI and streams its output lines to the UI; they carry the URL
/// and code to type when the browser does not open by itself.
async fn cli_login(
    app: &AppHandle,
    agent: &str,
    args: &[&str],
    env: &[(&str, String)],
) -> Result<(), String> {
    let mut cmd = {
        let argv = acp::argv(args);
        let mut c = Command::new(&argv[0]);
        c.args(&argv[1..]);
        c.envs(env.iter().map(|(k, v)| (k, v)));
        c
    };
    #[cfg(windows)]
    cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    #[cfg(unix)]
    cmd.process_group(0);
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| format!("could not start `{}`: {e}", args.join(" ")))?;
    let _guard = KillTree(child.id());
    let (tx, mut rx) = mpsc::unbounded_channel();
    pump(child.stdout.take().expect("stdout is piped"), tx.clone());
    pump(child.stderr.take().expect("stderr is piped"), tx);
    let mut tail: Vec<String> = Vec::new();
    // Ends when both pipes close, i.e. when the CLI exits.
    while let Some(line) = rx.recv().await {
        emit(app, agent, "output", Some(line.clone()));
        tail.push(line);
        if tail.len() > TAIL_LINES {
            tail.remove(0);
        }
    }
    let exit = child.wait().await.map_err(|e| e.to_string())?;
    if exit.success() {
        Ok(())
    } else {
        Err(tail.join(
            "
",
        ))
    }
}

/// Forwards the non-empty lines of a pipe until it closes.
fn pump<R: AsyncRead + Unpin + Send + 'static>(pipe: R, tx: mpsc::UnboundedSender<String>) {
    tauri::async_runtime::spawn(async move {
        let mut lines = BufReader::new(pipe).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let line = line.trim();
            if !line.is_empty() && tx.send(line.to_owned()).is_err() {
                break;
            }
        }
    });
}

/// `agy acp --login` logs in with Google interactively and exits; its output lines carry
/// the URL when the browser does not open. If that fails, the ACP `authenticate` call with
/// the Google method does the same through the running server.
async fn gemini_login(app: &AppHandle, agent: &str, home: Option<&Path>) -> Result<(), String> {
    let extra = accounts::args("gemini", home);
    let with_extra = |base: &[&'static str]| -> Vec<String> {
        base.iter()
            .map(|s| (*s).to_owned())
            .chain(extra.iter().cloned())
            .collect()
    };
    let login = with_extra(&["agy", "acp", "--login"]);
    if cli_login(
        app,
        agent,
        &login.iter().map(String::as_str).collect::<Vec<_>>(),
        &[],
    )
    .await
    .is_ok()
    {
        return Ok(());
    }
    // `_tree` outlives the connection and kills the CLI (and what it started) when done.
    let serve = with_extra(&["agy", "acp"]);
    let (acp_agent, _tree) =
        acp::launch(&serve.iter().map(String::as_str).collect::<Vec<_>>(), &[])?;
    let app = app.clone();
    let name = agent.to_owned();
    Client
        .v1()
        .connect_with(acp_agent, async move |cx: ConnectionTo<Agent>| {
            let init = cx
                .send_request(InitializeRequest::new(ProtocolVersion::V1))
                .block_task()
                .await?;
            let methods: Vec<(String, String)> = init
                .auth_methods
                .iter()
                .filter_map(|m| match m {
                    AuthMethod::Agent(a) => Some((a.id.0.to_string(), a.name.clone())),
                    _ => None,
                })
                .collect();
            // Logged so a wrong guess below can be fixed from what the CLI really offers.
            let list = methods
                .iter()
                .map(|(id, n)| format!("{id} ({n})"))
                .collect::<Vec<_>>()
                .join(", ");
            emit(
                &app,
                &name,
                "output",
                Some(format!("Sign-in methods: {list}")),
            );
            let Some(id) = methods
                .iter()
                .find(|(id, n)| id == "oauth-personal" || n.to_lowercase().contains("google"))
                .map(|(id, _)| id.clone())
            else {
                return Ok(Err("Gemini did not offer a Google sign-in".to_owned()));
            };
            cx.send_request(AuthenticateRequest::new(id))
                .block_task()
                .await?;
            Ok(Ok(()))
        })
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_agent_has_a_status() {
        for a in ["claude", "gemini", "codex", "grok", "cursor", "opencode"] {
            assert!(status(a, None).is_ok());
        }
        assert!(status("nope", None).is_err());
    }

    #[test]
    fn a_key_in_the_environment_counts_as_a_login() {
        let only = |name: &'static str, value: &'static str| {
            move |v: &str| (v == name).then(|| std::ffi::OsString::from(value))
        };
        assert!(env_login("claude", only("ANTHROPIC_API_KEY", "k")));
        assert!(!env_login("claude", only("ANTHROPIC_API_KEY", "")));
        assert!(!env_login("claude", only("OPENAI_API_KEY", "k")));
        assert!(env_login("codex", only("OPENAI_API_KEY", "k")));
        assert!(!env_login("codex", only("CODEX_HOME", "/no/such/folder")));
        assert!(!env_login("cursor", only("ANTHROPIC_API_KEY", "k")));
    }

    #[test]
    fn version_from_cli_output() {
        for (out, want) in [
            ("2.1.358 (Claude Code)", Some("2.1.358")),
            ("codex-cli 0.180.0", Some("0.180.0")),
            ("v2.6.7", Some("2.6.7")),
            ("grok 1.2.3-beta.1", Some("1.2.3-beta.1")),
            ("2026.12.01-abc123", Some("2026.12.01-abc123")),
            ("", None),
            ("command not found", None),
        ] {
            assert_eq!(version_in(out).as_deref(), want, "{out:?}");
        }
    }
}
