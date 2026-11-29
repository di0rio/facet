//! Claude Code, headless: `claude -p` with stream-json in and out. This is Claude Code itself
//! running on the user's own login, which is why it's used instead of the ACP adapter.
//! The process stays alive between turns. Stopping a turn uses the stream-json interrupt, which
//! keeps the partial reply in the session. If the process dies, the next prompt starts a new
//! one with `--resume`, so the conversation carries on.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command as Process};
use tokio::sync::mpsc;

use crate::chat::{ChatEvent, Command, Out, UsageWindow};
use crate::store::TurnUsage;

/// Keeps a console window from flashing up when a GUI app starts a console program.
#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const STDERR_LINES: usize = 5;

struct Proc {
    child: Child,
    stdin: ChildStdin,
    lines: Lines<BufReader<ChildStdout>>,
    /// Last lines of stderr, drained all the time so a chatty process never blocks on a
    /// full pipe; shown when the process dies.
    stderr: Arc<Mutex<VecDeque<String>>>,
}

// `claude` starts hooks and MCP servers of its own. On Unix it runs in its own process
// group, so killing the group takes them along instead of leaving orphans behind.
#[cfg(unix)]
impl Drop for Proc {
    fn drop(&mut self) {
        if let Some(pid) = self
            .child
            .id()
            .and_then(|id| rustix::process::Pid::from_raw(id.cast_signed()))
        {
            let _ = rustix::process::kill_process_group(pid, rustix::process::Signal::KILL);
        }
    }
}

// Windows has no process groups to signal; `taskkill /T` walks the process tree instead.
#[cfg(windows)]
impl Drop for Proc {
    fn drop(&mut self) {
        use std::os::windows::process::CommandExt;
        if let Some(pid) = self.child.id() {
            let _ = std::process::Command::new("taskkill")
                .args(["/T", "/F", "/PID", &pid.to_string()])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
    }
}

impl Proc {
    async fn send(&mut self, msg: &Value) -> std::io::Result<()> {
        self.stdin.write_all(format!("{msg}\n").as_bytes()).await
    }

    async fn death_note(&self) -> String {
        // Give the drain task a moment to read what the process wrote on its way out.
        tokio::time::sleep(Duration::from_millis(150)).await;
        let tail = self.stderr.lock().expect("stderr lock");
        if tail.is_empty() {
            "o `claude` encerrou sem responder".to_owned()
        } else {
            tail.iter().cloned().collect::<Vec<_>>().join("\n")
        }
    }
}

/// Stable on purpose: it is part of the cached prompt prefix, so text that varies per turn
/// would break the cache.
const CHAT_PROMPT: &str = "Você é um assistente de conversa. Responda em português do Brasil, a menos que o usuário use outro idioma. Use markdown quando ajudar.";

/// Chat mode runs `claude` bare: without these it inherits the user's whole Claude Code setup
/// (plugins and their hooks, MCP servers, skills, agents, coding tools), which measured about
/// 61k tokens on turn 1 and again, cached, on every later one. This is the one place to skip
/// for a future coding mode.
fn chat_args() -> [&'static str; 8] {
    [
        "--strict-mcp-config",
        "--setting-sources",
        "project",
        "--disable-slash-commands",
        "--tools",
        "",
        "--system-prompt",
        CHAT_PROMPT,
    ]
}

/// Every start goes through here (first prompt, new model, restart after a crash, a conversation
/// reopened from the history), so each one gets the same `chat_args`.
fn spawn(
    cwd: &Path,
    resume: Option<&str>,
    model: Option<&str>,
    autocompact: Option<&str>,
) -> Result<Proc, String> {
    // Resolved like the ACP agents: a `claude` outside this process's PATH still starts.
    let argv = crate::acp::argv(&["claude"]);
    let mut cmd = Process::new(&argv[0]);
    cmd.args(&argv[1..]);
    cmd.args([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--include-partial-messages",
        "--verbose",
    ]);
    cmd.args(chat_args());
    if let Some(id) = resume {
        cmd.args(["--resume", id]);
    }
    if let Some(m) = model {
        cmd.args(["--model", m]);
    }
    if let Some(a) = autocompact {
        cmd.args(["--autocompact", a]);
    }
    // Own group: terminal and job-control signals aimed at Facet's group don't reach the
    // agent, and the agent's don't reach Facet.
    #[cfg(unix)]
    cmd.process_group(0);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let mut child = cmd
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| {
            format!("não consegui iniciar o `claude` ({e}). Ele está instalado e no PATH?")
        })?;
    let stdin = child.stdin.take().expect("stdin is piped");
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr_pipe = child.stderr.take().expect("stderr is piped");
    let stderr = Arc::new(Mutex::new(VecDeque::new()));
    let tail = stderr.clone();
    tokio::spawn(async move {
        let mut lines = BufReader::new(stderr_pipe).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let mut tail = tail.lock().expect("stderr lock");
            if tail.len() == STDERR_LINES {
                tail.pop_front();
            }
            tail.push_back(line);
        }
    });
    Ok(Proc {
        child,
        stdin,
        lines: BufReader::new(stdout).lines(),
        stderr,
    })
}

/// Outcome of one stdout line within a turn.
enum Line {
    Continue,
    End(ChatEvent),
}

#[derive(Default)]
struct Turn {
    has_text: bool,
    interrupted: bool,
}

fn handle(out: &Out, line: &str, turn: &mut Turn, session_id: &mut Option<String>) -> Line {
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        return Line::Continue;
    };
    if let Some(id) = v["session_id"].as_str()
        && session_id.as_deref() != Some(id)
    {
        *session_id = Some(id.to_owned());
        out.session(id);
    }
    // Subagents stream their own messages; only the main conversation goes to the chat.
    if !v["parent_tool_use_id"].is_null() {
        return Line::Continue;
    }
    match v["type"].as_str() {
        Some("system") if v["subtype"] == "init" => {
            if let Some(id) = v["model"].as_str() {
                out.emit(model_event(id));
            }
            Line::Continue
        }
        Some("rate_limit_event") => {
            if let Some(windows) = v["rate_limit_info"]["unifiedWindows"].as_object() {
                let windows = windows
                    .iter()
                    .filter_map(|(key, w)| {
                        Some(UsageWindow {
                            name: match key.as_str() {
                                "five_hour" => "5h".into(),
                                "seven_day" => "7d".into(),
                                other => other.replace('_', " "),
                            },
                            used: w["utilization"].as_f64()?,
                            resets_at: w["resetsAt"].as_i64(),
                            resets_text: None,
                        })
                    })
                    .collect();
                out.emit(ChatEvent::Usage { windows });
            }
            Line::Continue
        }
        Some("stream_event") => {
            let ev = &v["event"];
            match ev["type"].as_str() {
                // A new text block after tool use would otherwise glue onto the previous one.
                Some("content_block_start")
                    if ev["content_block"]["type"] == "text" && turn.has_text =>
                {
                    out.emit(ChatEvent::Delta {
                        text: "\n\n".into(),
                    });
                }
                Some("content_block_delta") if ev["delta"]["type"] == "text_delta" => {
                    if let Some(text) = ev["delta"]["text"].as_str() {
                        turn.has_text = true;
                        out.emit(ChatEvent::Delta { text: text.into() });
                    }
                }
                _ => {}
            }
            Line::Continue
        }
        // An interrupted turn ends as an error result; for the user it's just stopped.
        Some("result") if turn.interrupted => Line::End(done(&v)),
        Some("result") if v["is_error"] == true => Line::End(ChatEvent::error(
            v["result"].as_str().unwrap_or("o Claude terminou com erro"),
        )),
        Some("result") => Line::End(done(&v)),
        _ => Line::Continue,
    }
}

/// The turn's token counts, when the result carries them.
fn done(result: &Value) -> ChatEvent {
    let u = &result["usage"];
    let n = |k: &str| u[k].as_u64();
    let usage = (|| {
        Some(TurnUsage {
            tokens_in: n("input_tokens")?,
            cache_write: n("cache_creation_input_tokens").unwrap_or(0),
            cache_read: n("cache_read_input_tokens").unwrap_or(0),
            tokens_out: n("output_tokens")?,
        })
    })();
    ChatEvent::Done { usage }
}

/// "claude-opus-5-5" becomes "Opus 5.5", and `value` is the `--model` alias it matches.
fn model_event(id: &str) -> ChatEvent {
    let mut parts = id.trim_start_matches("claude-").split('-');
    let family = parts.next().unwrap_or(id);
    let version: Vec<&str> = parts
        .take_while(|p| p.len() <= 2 && p.chars().all(|c| c.is_ascii_digit()))
        .collect();
    let mut chars = family.chars();
    let mut name: String = chars
        .next()
        .map(|c| c.to_uppercase().chain(chars).collect())
        .unwrap_or_default();
    if !version.is_empty() {
        name = format!("{name} {}", version.join("."));
    }
    let value = ["opus", "sonnet", "haiku"]
        .into_iter()
        .find(|alias| family == *alias)
        .unwrap_or("")
        .to_owned();
    ChatEvent::Model {
        name,
        value,
        options: Vec::new(),
    }
}

/// `resume` is the session of a conversation opened from the history: the first process
/// continues it exactly as one restarted after a crash would.
pub async fn run(
    out: Out,
    cwd: PathBuf,
    resume: Option<String>,
    mut rx: mpsc::UnboundedReceiver<Command>,
) {
    let mut session_id = resume;
    let mut model: Option<String> = None;
    let mut autocompact: Option<String> = None;
    let mut proc: Option<Proc> = None;

    while let Some(cmd) = rx.recv().await {
        let Command::Prompt {
            text,
            model: wanted,
            autocompact: wanted_compact,
            attachments,
        } = cmd
        else {
            continue; // nothing running to cancel
        };
        // `--model` and `--autocompact` are fixed per process: restart it, and `--resume`
        // keeps the conversation.
        if wanted != model || wanted_compact != autocompact {
            model = wanted;
            autocompact = wanted_compact;
            proc = None;
        }

        let content = match crate::attach::claude_content(&text, &attachments) {
            Ok(c) => c,
            Err(message) => {
                out.emit(ChatEvent::Error {
                    message,
                    auth: false,
                });
                continue;
            }
        };
        let msg = json!({ "type": "user", "message": { "role": "user", "content": content } });
        // A process that died between turns only shows it when written to: start a new one
        // with `--resume` and try once more before giving up.
        let mut sent = false;
        for _ in 0..2 {
            if proc.is_none() {
                match spawn(
                    &cwd,
                    session_id.as_deref(),
                    model.as_deref(),
                    autocompact.as_deref(),
                ) {
                    Ok(p) => proc = Some(p),
                    Err(message) => {
                        out.emit(ChatEvent::error(message));
                        break;
                    }
                }
            }
            let p = proc.as_mut().expect("process was just started");
            if p.send(&msg).await.is_ok() {
                sent = true;
                break;
            }
            proc = None;
        }
        if !sent {
            if proc.is_none() {
                continue; // spawn failed and already said why
            }
            out.emit(ChatEvent::error(
                "não consegui enviar a mensagem ao `claude`",
            ));
            proc = None;
            continue;
        }
        let p = proc.as_mut().expect("message was just sent");

        let mut turn = Turn::default();
        let mut dead = false;
        let end = loop {
            tokio::select! {
                line = p.lines.next_line() => match line {
                    Ok(Some(line)) => {
                        if let Line::End(ev) = handle(&out, &line, &mut turn, &mut session_id) {
                            break ev;
                        }
                    }
                    // stdout closed mid-turn: the process died, and stderr says why.
                    _ => {
                        dead = true;
                        break ChatEvent::error(p.death_note().await);
                    }
                },
                cmd = rx.recv() => match cmd {
                    Some(Command::Cancel) if !turn.interrupted => {
                        turn.interrupted = true;
                        let req = json!({
                            "type": "control_request",
                            "request_id": "facet-interrupt",
                            "request": { "subtype": "interrupt" },
                        });
                        if p.send(&req).await.is_err() {
                            dead = true;
                            break ChatEvent::Done { usage: None };
                        }
                    }
                    Some(_) => {} // a second stop, or a prompt: the UI only sends between turns
                    None => return,
                },
            }
        };
        if dead {
            proc = None;
        }
        out.emit(end);
    }
}
