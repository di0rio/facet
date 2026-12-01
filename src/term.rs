//! The embedded terminal: a shell in a pseudo-terminal, one per conversation, started in the
//! conversation's project folder (the home folder in Chat mode). It is the user's own shell and
//! is not connected to any agent: nothing typed or printed here ever reaches a model.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Sender, channel};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use portable_pty::{CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

struct Pty {
    /// Unique per shell, unlike the key, which a new conversation's terminal changes once.
    id: u64,
    master: Box<dyn MasterPty + Send>,
    /// What the user types, for the pty's writer thread (see `spawn_writer`).
    input: Sender<Vec<u8>>,
    pid: Option<u32>,
}

impl Drop for Pty {
    /// The shell's children (a dev server, say) must die with it, like an agent's process tree.
    fn drop(&mut self) {
        let Some(pid) = self.pid else { return };
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill")
                .args(["/T", "/F", "/PID", &pid.to_string()])
                .creation_flags(crate::claude::CREATE_NO_WINDOW)
                .output();
        }
        // The pty makes the shell a session leader, so its pid is also its process group.
        #[cfg(unix)]
        if let Some(pid) = rustix::process::Pid::from_raw(pid.cast_signed()) {
            let _ = rustix::process::kill_process_group(pid, rustix::process::Signal::KILL);
        }
    }
}

/// Terminals by key: a conversation's id, or `draft` for one not started yet.
#[derive(Default)]
pub struct Terms(Mutex<HashMap<String, Pty>>);

impl Terms {
    fn map(&self) -> std::sync::MutexGuard<'_, HashMap<String, Pty>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Ends the terminal of conversation `key` and everything it started.
    pub fn close(&self, key: &str) {
        self.map().remove(key);
    }

    fn key_of(&self, id: u64) -> Option<String> {
        self.map()
            .iter()
            .find(|(_, p)| p.id == id)
            .map(|(k, _)| k.clone())
    }

    /// The shell with id `id` ended by itself: forgets it and says whose it was. `None` when it
    /// was closed on purpose.
    fn finished(&self, id: u64) -> Option<String> {
        let mut map = self.map();
        let key = map.iter().find(|(_, p)| p.id == id)?.0.clone();
        map.remove(&key);
        Some(key)
    }

    /// For app exit: no shell may outlive the window.
    pub fn clear(&self) {
        self.map().clear();
    }
}

#[derive(Clone, Serialize)]
struct Output {
    key: String,
    /// Base64: terminal output is bytes, and not always valid UTF-8 at chunk edges.
    data: String,
}

fn home() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}

fn shell() -> String {
    if cfg!(windows) {
        "powershell.exe".to_owned()
    } else {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_owned())
    }
}

/// Writes to the pty on a thread of its own. A pty takes about 4 KB of input that nobody reads
/// yet; past that a write waits until the program in front reads, which a dev server never does.
/// `term_write` runs on the UI's main thread, so a paste there froze the whole window. One thread
/// per pty also keeps keystrokes in order. It ends when the `Pty` (the sender) is dropped.
fn spawn_writer(mut w: Box<dyn Write + Send>) -> Sender<Vec<u8>> {
    let (tx, rx) = channel::<Vec<u8>>();
    std::thread::spawn(move || {
        for bytes in rx {
            if w.write_all(&bytes).and_then(|()| w.flush()).is_err() {
                break;
            }
        }
    });
    tx
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// Starts the shell for `key` unless one is already running. Returns whether it started now,
/// so the UI knows to show it empty.
#[tauri::command]
pub fn term_open(
    app: AppHandle,
    terms: State<'_, Terms>,
    key: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<bool, String> {
    let mut cmd = CommandBuilder::new(shell());
    if cfg!(windows) {
        cmd.arg("-NoLogo");
    }
    start(&app, &terms, key, cmd, cwd, cols, rows)
}

/// What the "Claude Code" tab starts with: the composer's picks for Claude.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeOpts {
    /// The project folder, as for a shell tab.
    cwd: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    autocompact: Option<String>,
    account: Option<String>,
    terse: bool,
    rtk: bool,
    auto: bool,
    lean: bool,
    #[serde(default)]
    mcps: Vec<String>,
    /// The "Subagentes" switch off.
    #[serde(default)]
    no_subagents: bool,
}

/// A terminal tab running the interactive `claude` (not a shell) in the project folder, with
/// Código mode's lean setup. Headless `claude -p` is reported to the plan as the SDK; this is
/// the same program a terminal runs, so its use counts like the terminal's (issue #29).
#[tauri::command]
pub fn term_claude(
    app: AppHandle,
    terms: State<'_, Terms>,
    accounts: State<'_, crate::accounts::Accounts>,
    key: String,
    cols: u16,
    rows: u16,
    opts: ClaudeOpts,
) -> Result<bool, String> {
    let home = accounts.dir("claude", opts.account.as_deref());
    let rtk = opts.rtk.then(|| crate::rtk::Rtk::locate(&app)).flatten();
    // One folder per conversation for the lean files (`claude` reads them only at start, so a
    // second tab rewriting them is harmless). A key is "<conversation>#<tab>" or "draft#<tab>".
    let lean_dir = app.path().app_data_dir().ok().map(|d| {
        let name: String = key
            .split('#')
            .next()
            .unwrap_or_default()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect();
        d.join("lean").join(format!("term-{name}"))
    });
    let pick = crate::claude::Pick {
        model: opts.model.as_deref(),
        autocompact: opts.autocompact.as_deref(),
        effort: opts.effort.as_deref(),
        terse: opts.terse,
        auto: opts.auto,
        lean: lean_dir
            .as_deref()
            .filter(|_| opts.lean)
            .map(|d| (opts.mcps.as_slice(), !opts.no_subagents, d)),
    };
    let (argv, env) = crate::claude::interactive(pick, home.as_deref(), rtk.as_ref());
    let mut cmd = CommandBuilder::new(&argv[0]);
    cmd.args(&argv[1..]);
    for (k, v) in env {
        cmd.env(k, v);
    }
    start(&app, &terms, key, cmd, opts.cwd, cols, rows)
}

/// Runs `cmd` in a new pty for `key` unless one is already running there.
fn start(
    app: &AppHandle,
    terms: &Terms,
    key: String,
    mut cmd: CommandBuilder,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<bool, String> {
    let mut map = terms.map();
    if map.contains_key(&key) {
        return Ok(false);
    }
    let pair = native_pty_system()
        .openpty(size(cols, rows))
        .map_err(|e| e.to_string())?;
    cmd.env("TERM", "xterm-256color");
    // The conversation's folder, or home when it is gone or there is none (Chat mode).
    if let Some(dir) = cwd.map(PathBuf::from).filter(|d| d.is_dir()).or_else(home) {
        cmd.cwd(dir);
    }
    let app = app.clone();
    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("could not open the terminal: {e}"))?;
    let pid = child.process_id();
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let input = spawn_writer(pair.master.take_writer().map_err(|e| e.to_string())?);
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    map.insert(
        key.clone(),
        Pty {
            id,
            master: pair.master,
            input,
            pid,
        },
    );
    drop(map);

    // A blocking read on its own thread: it ends when the shell does, or when `close` drops
    // the pty, and then tells the UI.
    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 {
                break;
            }
            let data = STANDARD.encode(&buf[..n]);
            // Only fails if the window is gone.
            // The key is looked up each time: it changes if the conversation gets its id.
            let Some(key) = app.state::<Terms>().key_of(id) else {
                break;
            };
            let _ = app.emit("term", Output { key, data });
        }
        // Reaped here, once the shell is gone (it exited, or `close` killed it), or it stays a
        // zombie in the process table until Facet quits.
        let _ = child.wait();
        if let Some(key) = app.state::<Terms>().finished(id) {
            let _ = app.emit("term-exit", key);
        }
    });
    Ok(true)
}

#[tauri::command]
pub fn term_write(terms: State<'_, Terms>, key: String, data: String) {
    if let Some(p) = terms.map().get(&key) {
        // Only fails once the writer thread is gone, that is, the shell is.
        let _ = p.input.send(data.into_bytes());
    }
}

#[tauri::command]
pub fn term_resize(terms: State<'_, Terms>, key: String, cols: u16, rows: u16) {
    if let Some(p) = terms.map().get(&key) {
        let _ = p.master.resize(size(cols, rows));
    }
}

#[tauri::command]
pub fn term_close(terms: State<'_, Terms>, key: String) {
    terms.close(&key);
}

/// A terminal opened before its conversation existed takes the conversation's id.
#[tauri::command]
pub fn term_rekey(terms: State<'_, Terms>, from: String, to: String) {
    let mut map = terms.map();
    if let Some(p) = map.remove(&from) {
        map.insert(to, p);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real shell in a real pty: it answers a command, and dropping it ends the process.
    #[test]
    fn shell_runs_a_command_and_dies_with_the_pty() {
        let pair = native_pty_system().openpty(size(80, 24)).unwrap();
        let mut cmd = CommandBuilder::new(shell());
        if cfg!(windows) {
            cmd.args(["-NoLogo", "-NoProfile"]);
        }
        let child = pair.slave.spawn_command(cmd).unwrap();
        let pid = child.process_id().unwrap();
        let mut reader = pair.master.try_clone_reader().unwrap();
        let input = spawn_writer(pair.master.take_writer().unwrap());
        let pty = Pty {
            id: 0,
            master: pair.master,
            input,
            pid: Some(pid),
        };
        // ConPTY asks where the cursor is and waits; a terminal widget answers on its own (xterm.js
        // does), a bare test has to. Only there: a Unix shell's line editor would read the reply as
        // typed keys and garble the command below.
        if cfg!(windows) {
            pty.input.send(b"\x1b[1;1R".to_vec()).unwrap();
        }
        // The sum is evaluated by the shell (sh and PowerShell both read $(( ))), so the echo of
        // the typed line cannot pass for the result.
        pty.input
            .send(b"echo facet-$((20+22))\r\n".to_vec())
            .unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut seen = String::new();
            let mut buf = [0u8; 4096];
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 {
                    break;
                }
                seen.push_str(&String::from_utf8_lossy(&buf[..n]));
                if seen.contains("facet-42") {
                    let _ = tx.send(true);
                    return;
                }
            }
            let _ = tx.send(false);
        });
        let ok = rx
            .recv_timeout(std::time::Duration::from_secs(20))
            .unwrap_or(false);
        drop(pty);
        assert!(ok, "the shell never printed the command's result");
    }

    /// A paste far bigger than the pty's input buffer, while the program in front never reads:
    /// sending must return at once (it runs on the UI thread), not wait for the program.
    #[cfg(unix)]
    #[test]
    fn a_big_paste_never_blocks_the_sender() {
        let pair = native_pty_system().openpty(size(80, 24)).unwrap();
        let mut cmd = CommandBuilder::new("sleep");
        cmd.arg("30");
        let child = pair.slave.spawn_command(cmd).unwrap();
        let pty = Pty {
            id: 0,
            input: spawn_writer(pair.master.take_writer().unwrap()),
            master: pair.master,
            pid: child.process_id(),
        };
        let start = std::time::Instant::now();
        pty.input.send(vec![b'x'; 256 * 1024]).unwrap();
        pty.input.send(b"more".to_vec()).unwrap();
        assert!(start.elapsed() < std::time::Duration::from_secs(1));
        drop(pty);
    }
}
