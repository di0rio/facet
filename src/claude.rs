//! Claude Code, headless: `claude -p` with stream-json in and out. This is Claude Code itself
//! running on the user's own login, which is why it's used instead of the ACP adapter.
//! The process stays alive between turns. Stopping a turn uses the stream-json interrupt, which
//! keeps the partial reply in the session. If the process dies, the next prompt starts a new
//! one with `--resume`, so the conversation carries on.

use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command as Process};
use tokio::sync::mpsc;

use crate::chat::{ChatEvent, Command, Out, UsageWindow, clip};
use crate::code::{DiffView, PermOption, Prompt};
use crate::rtk::Rtk;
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
    /// Subagents started and not finished. They live inside this process, so when it goes
    /// (crash, `/compact`, a restart for new flags) their end never comes: `out` is told instead,
    /// or the UI shows them running forever.
    agents: HashSet<String>,
    out: Option<Out>,
}

impl Proc {
    fn stop_agents(&mut self) {
        let Some(out) = &self.out else { return };
        for id in self.agents.drain() {
            out.emit(ChatEvent::Agent {
                id,
                title: None,
                role: None,
                background: None,
                activity: None,
                tokens: None,
                tools: None,
                ms: None,
                status: Some("stopped".to_owned()),
            });
        }
    }
}

// `claude` starts hooks and MCP servers of its own. On Unix it runs in its own process
// group, so killing the group takes them along instead of leaving orphans behind.
#[cfg(unix)]
impl Drop for Proc {
    fn drop(&mut self) {
        self.stop_agents();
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
        self.stop_agents();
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
            "`claude` exited without replying".to_owned()
        } else {
            tail.iter().cloned().collect::<Vec<_>>().join("\n")
        }
    }
}

/// Stable on purpose: it is part of the cached prompt prefix, so text that varies per turn
/// would break the cache.
const CHAT_PROMPT: &str = "You are a chat assistant. Reply in the language the user writes in. Use markdown when it helps.";

/// Our own wording for "Respostas curtas": cuts filler, keeps what must stay exact. Stable, so
/// it keeps the cached prefix intact. A caveman "ultra" wording was measured against it and
/// changed nothing: the user's own CLAUDE.md style already applies, and output is ~10% of a
/// turn's cost.
pub const TERSE: &str = "Reply short and direct: no preamble, filler, pleasantries or recap of what you just did; fragments are fine. Code, commands and errors stay exact. Reply in the user's language.";

/// Chat mode runs `claude` bare: without these it inherits the user's whole Claude Code setup
/// (plugins and their hooks, MCP servers, skills, agents, coding tools), which measured about
/// 61k tokens on turn 1 and again, cached, on every later one. Código mode skips them: there
/// the agent is meant to have its tools and the user's own setup.
/// `web` ("Web e instruções no Chat", off unless asked for) brings back what improves answers:
/// web search, pre-approved since Chat has nobody to ask, and the user's global CLAUDE.md and
/// rules. Not WebFetch: approved with no one asking, a page could tell the model to fetch an
/// address carrying the chat's content, and the chat may hold pasted secrets. Measured: 2.8k
/// tokens of prefix instead of 1.0k, plus what each search brings into the context.
fn chat_args(terse: bool, web: bool) -> Vec<String> {
    let mut prompt = if terse {
        format!("{CHAT_PROMPT} {TERSE}")
    } else {
        CHAT_PROMPT.to_owned()
    };
    let rules = if web {
        crate::lean::user_instructions()
    } else {
        String::new()
    };
    if !rules.is_empty() {
        prompt = format!("{prompt}\n\n{rules}");
    }
    let tools = if web { "WebSearch" } else { "" };
    let mut a: Vec<String> = [
        "--strict-mcp-config",
        "--setting-sources",
        "project",
        "--disable-slash-commands",
        "--tools",
        tools,
    ]
    .map(String::from)
    .into();
    if web {
        a.extend(["--allowedTools".into(), tools.into()]);
    }
    a.extend(["--system-prompt".into(), prompt]);
    a
}

/// How Facet's `claude` processes name themselves to Anthropic (`cc_entrypoint` in the billing
/// header and the User-Agent). Left alone, `-p` reports `sdk-cli`, which independent A/B tests
/// (anthropics/claude-code#97074) measured using the 5h window about 2-3x faster per token than
/// the interactive CLI, while an app's own label was metered at the interactive rate. It is
/// Facet's own name and never `cli`: that would be passing as the terminal.
const ENTRYPOINT: &str = "facet";

/// The levels `claude --effort` accepts; anything else is dropped instead of failing the start.
fn effort_level(wanted: &str) -> Option<&'static str> {
    ["low", "medium", "high", "xhigh", "max"]
        .into_iter()
        .find(|l| *l == wanted)
}

/// Código-mode helpers: the bundled rtk, and the folder for the "Código enxuto" files.
pub struct Extras {
    pub rtk: Option<Rtk>,
    pub lean_dir: Option<PathBuf>,
}

/// What the user picked that is fixed for the life of one `claude` process.
struct Pick<'a> {
    model: Option<&'a str>,
    autocompact: Option<&'a str>,
    effort: Option<&'a str>,
    terse: bool,
    /// Código mode: `--permission-mode auto`.
    auto: bool,
    /// "Código enxuto": the ticked MCP servers, whether subagents stay, and the folder for the
    /// files handed to `claude`.
    lean: Option<(&'a [String], bool, &'a Path)>,
    /// A process that only runs `/compact` (see `compact`): it keeps slash commands.
    compacting: bool,
    /// Chat: web tools and the user's instructions (see `chat_args`).
    web: bool,
}

/// Every start goes through here (first prompt, new model, restart after a crash, a conversation
/// reopened from the history), so each one gets the same arguments for the mode.
fn spawn(
    cwd: &Path,
    resume: Option<&str>,
    at: Option<&str>,
    pick: Pick<'_>,
    code: bool,
    home: Option<&Path>,
    rtk: Option<&Rtk>,
) -> Result<Proc, String> {
    let Pick {
        model,
        autocompact,
        effort,
        terse,
        auto,
        lean,
        compacting,
        web,
    } = pick;
    let slash = |a: &String| !(compacting && a == "--disable-slash-commands");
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
        // Hidden flag (not in `--help`, seen in 2.1.332): without it recent models stream
        // thinking blocks with empty text, so there is nothing to show while it thinks.
        "--thinking-display",
        "summarized",
    ]);
    if code {
        // Permission requests come to Facet as `can_use_tool` control requests on stdout, and
        // the answer goes back on stdin, instead of being decided by the CLI alone.
        cmd.args(["--permission-prompt-tool", "stdio"]);
        if auto {
            cmd.args(["--permission-mode", "auto"]);
        }
        if let Some((mcps, subagents, dir)) = lean {
            cmd.args(
                crate::lean::args(dir, home, mcps, subagents, terse.then_some(TERSE))
                    .into_iter()
                    .filter(slash),
            );
            cmd.envs(crate::lean::env());
        } else if terse {
            cmd.args(["--append-system-prompt", TERSE]);
        }
        // Extra settings for this process only; the user's own are merged, not replaced.
        if let Some(f) = rtk.and_then(Rtk::claude_settings) {
            cmd.arg("--settings").arg(f);
        }
    } else {
        cmd.args(chat_args(terse, web).into_iter().filter(slash));
    }
    if let Some(id) = resume {
        cmd.args(["--resume", id]);
        if let Some(at) = at {
            cmd.args(["--resume-session-at", at]);
        }
    }
    if let Some(m) = model {
        cmd.args(["--model", m]);
    }
    if let Some(a) = autocompact {
        cmd.args(["--autocompact", a]);
    }
    if let Some(e) = effort.and_then(effort_level) {
        cmd.args(["--effort", e]);
    }
    // An extra account is a separate config dir: its login and its sessions live there.
    cmd.envs(crate::accounts::env("claude", home));
    if let Some(r) = rtk {
        cmd.envs(r.env());
    }
    // Set last and not only when missing: a Facet opened from inside a Claude session inherits
    // that session's label.
    cmd.env("CLAUDE_CODE_ENTRYPOINT", ENTRYPOINT);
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
        .map_err(|e| format!("could not start `claude` ({e}). Is it installed and on PATH?"))?;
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
        agents: HashSet::new(),
        out: None,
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
    has_thinking: bool,
    interrupted: bool,
}

/// What Código mode needs while reading the stream.
struct Ctx {
    code: bool,
    cwd: PathBuf,
    /// Control responses (permission answers) waiting to be written to the process.
    answers: mpsc::UnboundedSender<Value>,
}

fn rel(cwd: &Path, path: &str) -> String {
    Path::new(path)
        .strip_prefix(cwd)
        .map_or_else(|_| path.to_owned(), |p| p.display().to_string())
}

fn first_line(text: &str) -> String {
    let line = text.lines().next().unwrap_or("").trim();
    match line.char_indices().nth(80) {
        Some((i, _)) => format!("{}…", &line[..i]),
        None => line.to_owned(),
    }
}

/// A short title for the tool row ("Reading src/main.rs") and its category.
fn tool_row(name: &str, input: &Value, cwd: &Path) -> (String, &'static str) {
    let path = rel(
        cwd,
        input["file_path"]
            .as_str()
            .or_else(|| input["notebook_path"].as_str())
            .unwrap_or(""),
    );
    let text = |k: &str| first_line(input[k].as_str().unwrap_or(""));
    match name {
        "Read" => (format!("Reading {path}"), "read"),
        "Write" | "Edit" | "MultiEdit" | "NotebookEdit" => (format!("Editing {path}"), "edit"),
        "Bash" => (format!("Running {}", text("command")), "execute"),
        "Grep" => (format!("Searching {}", text("pattern")), "search"),
        "Glob" => (format!("Listing {}", text("pattern")), "search"),
        "WebFetch" => (format!("Reading {}", text("url")), "fetch"),
        "WebSearch" => (format!("Searching the web for {}", text("query")), "fetch"),
        _ => (name.to_owned(), "other"),
    }
}

/// A tool result is a string or a list of blocks; only the text is shown.
fn result_text(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter_map(|b| b["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// An existing file's text for the diff, unless it is not text or is too big to show.
fn existing(path: &str) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.len() > 200_000 {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

/// The permission card for a tool the CLI wants to run. "Always" is only offered when the CLI
/// suggested a rule to remember (`permission_suggestions`), since that is what it applies.
fn permission_prompt(tool: &str, input: &Value, suggestions: &Value, cwd: &Path) -> Prompt {
    let file = input["file_path"]
        .as_str()
        .or_else(|| input["notebook_path"].as_str())
        .unwrap_or("");
    let (title, category, detail, diff) = match tool {
        "Edit" => (
            format!("Edit file {}", rel(cwd, file)),
            "edit",
            None,
            Some(DiffView {
                path: rel(cwd, file),
                old: Some(input["old_string"].as_str().unwrap_or("").to_owned()),
                new: input["new_string"].as_str().unwrap_or("").to_owned(),
            }),
        ),
        "MultiEdit" => {
            let edits = input["edits"].as_array().cloned().unwrap_or_default();
            let join = |k: &str| {
                edits
                    .iter()
                    .filter_map(|e| e[k].as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            (
                format!("Edit file {}", rel(cwd, file)),
                "edit",
                None,
                Some(DiffView {
                    path: rel(cwd, file),
                    old: Some(join("old_string")),
                    new: join("new_string"),
                }),
            )
        }
        "Write" => {
            let old = existing(file);
            let verb = if old.is_some() { "Rewrite" } else { "Create" };
            (
                format!("{verb} file {}", rel(cwd, file)),
                "edit",
                None,
                Some(DiffView {
                    path: rel(cwd, file),
                    old,
                    new: input["content"].as_str().unwrap_or("").to_owned(),
                }),
            )
        }
        "Bash" => (
            "Run command".to_owned(),
            "execute",
            input["command"].as_str().map(str::to_owned),
            None,
        ),
        other => {
            let (title, category) = tool_row(other, input, cwd);
            (title, category, None, None)
        }
    };
    let always = suggestions.as_array().is_some_and(|a| !a.is_empty());
    let mut options = vec![PermOption {
        id: "allow".into(),
        name: "Permitir".into(),
        kind: "allow_once".into(),
    }];
    if always {
        options.push(PermOption {
            id: "allow_always".into(),
            name: "Permitir sempre nesta conversa".into(),
            kind: "allow_always".into(),
        });
    }
    options.push(PermOption {
        id: "deny".into(),
        name: "Negar".into(),
        kind: "reject_once".into(),
    });
    Prompt {
        title,
        tool: category.to_owned(),
        detail: detail.map(|d| clip(&d)),
        diff,
        options,
    }
}

/// The control response for the user's choice. Anything but an allow is a refusal.
fn permission_reply(
    request_id: &str,
    choice: Option<&str>,
    input: &Value,
    suggestions: &Value,
) -> Value {
    let body = match choice {
        Some("allow") => json!({ "behavior": "allow", "updatedInput": input }),
        Some("allow_always") => json!({
            "behavior": "allow",
            "updatedInput": input,
            "updatedPermissions": suggestions,
        }),
        _ => json!({ "behavior": "deny", "message": "The user did not allow this action." }),
    };
    json!({
        "type": "control_response",
        "response": { "subtype": "success", "request_id": request_id, "response": body },
    })
}

fn handle(
    out: &Out,
    line: &str,
    turn: &mut Turn,
    session_id: &mut Option<String>,
    ctx: &Ctx,
    agents: &mut HashSet<String>,
) -> Line {
    let Ok(v) = serde_json::from_str::<Value>(line) else {
        return Line::Continue;
    };
    if let Some(id) = v["session_id"].as_str()
        && session_id.as_deref() != Some(id)
    {
        *session_id = Some(id.to_owned());
        out.session(id);
    }
    if v["type"] == "system"
        && let Some(ev) = agent_event(&v)
    {
        track(agents, &ev);
        out.emit(ev);
        return Line::Continue;
    }
    // Subagents stream their own messages; only the main conversation goes to the chat.
    if !v["parent_tool_use_id"].is_null() {
        return Line::Continue;
    }
    // Each content block comes as its own message; the last one with text is where a later
    // cut of the conversation resumes (`Store::truncate`). Not a tool call: resuming right after
    // one would leave it without its result.
    if v["type"] == "assistant"
        && v["message"]["content"]
            .as_array()
            .is_some_and(|c| c.iter().any(|b| b["type"] == "text"))
        && let Some(id) = v["uuid"].as_str()
    {
        out.reached(id);
    }
    match v["type"].as_str() {
        Some("system") if v["subtype"] == "init" => {
            if let Some(id) = v["model"].as_str() {
                out.emit(model_event(id));
            }
            Line::Continue
        }
        // Código mode: what the agent did, as muted rows. Subagents were filtered out above.
        Some("assistant") if ctx.code => {
            for b in v["message"]["content"].as_array().into_iter().flatten() {
                if b["type"] == "tool_use"
                    && let Some(id) = b["id"].as_str()
                {
                    let (title, tool) =
                        tool_row(b["name"].as_str().unwrap_or(""), &b["input"], &ctx.cwd);
                    out.emit(ChatEvent::Tool {
                        id: id.to_owned(),
                        title: Some(title),
                        tool: Some(tool.to_owned()),
                        status: Some("running".to_owned()),
                        output: None,
                    });
                }
            }
            Line::Continue
        }
        Some("user") if ctx.code => {
            for b in v["message"]["content"].as_array().into_iter().flatten() {
                if b["type"] == "tool_result"
                    && let Some(id) = b["tool_use_id"].as_str()
                {
                    let text = result_text(&b["content"]);
                    out.emit(ChatEvent::Tool {
                        id: id.to_owned(),
                        title: None,
                        tool: None,
                        status: Some(
                            if b["is_error"] == true {
                                "failed"
                            } else {
                                "done"
                            }
                            .to_owned(),
                        ),
                        output: (!text.trim().is_empty()).then(|| clip(&text)),
                    });
                }
            }
            Line::Continue
        }
        Some("control_request") if ctx.code && v["request"]["subtype"] == "can_use_tool" => {
            let req = &v["request"];
            let request_id = v["request_id"].as_str().unwrap_or("").to_owned();
            let input = req["input"].clone();
            let suggestions = req["permission_suggestions"].clone();
            let prompt = permission_prompt(
                req["tool_name"].as_str().unwrap_or(""),
                &input,
                &suggestions,
                &ctx.cwd,
            );
            // The wait is its own task: this loop keeps reading, and a stop can still get in.
            let (out, answers) = (out.clone(), ctx.answers.clone());
            tokio::spawn(async move {
                let choice = out.ask(prompt).await;
                let _ = answers.send(permission_reply(
                    &request_id,
                    choice.as_deref(),
                    &input,
                    &suggestions,
                ));
            });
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
                out.emit(ChatEvent::Usage {
                    windows,
                    account: None,
                });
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
                // Two thinking blocks in one turn read as one paragraph otherwise.
                Some("content_block_start")
                    if ev["content_block"]["type"] == "thinking" && turn.has_thinking =>
                {
                    out.emit(ChatEvent::Thinking {
                        text: "\n\n".into(),
                    });
                }
                Some("content_block_delta") if ev["delta"]["type"] == "thinking_delta" => {
                    if let Some(text) = ev["delta"]["thinking"].as_str().filter(|t| !t.is_empty()) {
                        turn.has_thinking = true;
                        out.emit(ChatEvent::Thinking { text: text.into() });
                    }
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
        Some("result") if turn.interrupted => {
            context(out, &v);
            Line::End(done(&v))
        }
        Some("result") if v["is_error"] == true => Line::End(ChatEvent::error(error_text(&v))),
        Some("result") => {
            context(out, &v);
            Line::End(done(&v))
        }
        _ => Line::Continue,
    }
}

/// "Resumir conversa parada": Claude Code's own idle compaction (2.1.290+) summarizes a chat of
/// 200k tokens or more at 90% of the cache's hour, while the summary request can still read the
/// chat from the cache. It only runs in interactive sessions, never in `-p`; same numbers here.
const IDLE_COMPACT_MIN: u64 = 200_000;
const IDLE_COMPACT_AFTER: Duration = Duration::from_secs(54 * 60);

/// Claude's own `/compact` on `session`, in a process of its own. `/compact` is a slash command,
/// which the conversation's processes run without (see `chat_args`). With the same model and
/// setup, the summary request reads the conversation from the cache instead of resending it
/// (measured: 10.2k read from cache, 2.2k sent fresh). Answers the context size it ended with.
async fn compact(
    cwd: &Path,
    session: &str,
    pick: Pick<'_>,
    code: bool,
    home: Option<&Path>,
    rtk: Option<&Rtk>,
) -> Result<u64, String> {
    let mut p = spawn(cwd, Some(session), None, pick, code, home, rtk)?;
    let msg = json!({ "type": "user", "message": { "role": "user", "content": "/compact" } });
    p.send(&msg).await.map_err(|e| e.to_string())?;
    let mut post = None;
    loop {
        let Ok(Some(line)) = p.lines.next_line().await else {
            return Err(p.death_note().await);
        };
        let Ok(v) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        match v["type"].as_str() {
            Some("system") if v["subtype"] == "compact_boundary" => {
                post = v["compact_metadata"]["post_tokens"].as_u64();
            }
            // A refused `/compact` ends as a plain success with a sentence and no boundary.
            Some("result") => {
                return match post {
                    Some(n) if v["is_error"] != true => Ok(n),
                    _ => Err(error_text(&v).to_owned()),
                };
            }
            _ => {}
        }
    }
}

/// A failed turn's reason. Errors raised before any request (a bad flag value, say) leave
/// `result` empty and come in `errors`.
fn error_text(result: &Value) -> &str {
    result["result"]
        .as_str()
        .filter(|t| !t.is_empty())
        .or_else(|| result["errors"][0].as_str())
        .unwrap_or("Claude ended with an error")
}

/// How the CLI refuses a `--resume-session-at` id its session does not hold, before any request.
const MISSING_POINT: &str = "No message found with message.uuid";

fn missing_point(end: &ChatEvent) -> bool {
    matches!(end, ChatEvent::Error { message, .. } if message.starts_with(MISSING_POINT))
}

/// The context the next turn starts from: the prompt of the turn's last API call (a turn with
/// tools makes several) plus what it wrote. The window size only comes in `modelUsage`.
fn context(out: &Out, result: &Value) {
    let Some(size) = result["modelUsage"]
        .as_object()
        .and_then(|m| m.values().filter_map(|u| u["contextWindow"].as_u64()).max())
    else {
        return;
    };
    let u = &result["usage"];
    let last = u["iterations"]
        .as_array()
        .and_then(|i| i.last())
        .unwrap_or(u);
    let n = |k: &str| last[k].as_u64().unwrap_or(0);
    let used = n("input_tokens")
        + n("cache_creation_input_tokens")
        + n("cache_read_input_tokens")
        + n("output_tokens");
    if used > 0 {
        out.emit(ChatEvent::Context { used, size });
    }
}

/// Keeps `agents` (see `Proc::agents`) in step with an `Agent` event. Only the ones the UI has a
/// card for: shell tasks send `running` updates too.
fn track(agents: &mut HashSet<String>, ev: &ChatEvent) {
    if let ChatEvent::Agent {
        id, title, status, ..
    } = ev
    {
        match status.as_deref() {
            Some("running") if title.is_some() => agents.insert(id.clone()),
            Some("running") | None => false,
            Some(_) => agents.remove(id),
        };
    }
}

/// Claude's `task_*` system events about subagents, as `Agent` events. Background shell tasks
/// send the same events with another `task_type`; only agents are shown.
fn agent_event(v: &Value) -> Option<ChatEvent> {
    let text = |k: &str| v[k].as_str().map(str::to_owned);
    let u = &v["usage"];
    let (started, progress) = match v["subtype"].as_str()? {
        "task_started" if v["task_type"].as_str().is_none_or(|t| t == "local_agent") => {
            (true, false)
        }
        "task_progress" => (false, true),
        "task_updated" | "task_notification" => (false, false),
        _ => return None,
    };
    let status = if started {
        Some("running".to_owned())
    } else {
        v["patch"]["status"]
            .as_str()
            .map(str::to_owned)
            .or_else(|| text("status"))
    };
    Some(ChatEvent::Agent {
        id: text("task_id")?,
        title: started.then(|| text("description")).flatten(),
        role: started.then(|| text("subagent_type")).flatten(),
        background: started.then(|| v["is_backgrounded"].as_bool()).flatten(),
        activity: progress.then(|| text("description")).flatten(),
        tokens: u["total_tokens"].as_u64(),
        tools: u["tool_uses"].as_u64(),
        ms: u["duration_ms"].as_u64(),
        status,
    })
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
    let value = ["fable", "opus", "sonnet", "haiku"]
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
    home: Option<PathBuf>,
    resume: Option<String>,
    code: bool,
    extras: Extras,
    mut rx: mpsc::UnboundedReceiver<Command>,
) {
    let Extras { rtk, lean_dir } = extras;
    let (answers, mut answers_rx) = mpsc::unbounded_channel();
    let ctx = Ctx { code, cwd, answers };
    let mut session_id = resume;
    let mut model: Option<String> = None;
    let mut autocompact: Option<String> = None;
    let mut effort: Option<String> = None;
    let mut terse = true;
    // Fixed at the first prompt: a mid-conversation change would rewrite the cached prefix.
    let mut lean: Option<(Vec<String>, bool)> = None;
    let mut lean_set = false;
    let mut rtk_on = false;
    let mut auto = false;
    let mut web = false;
    let mut proc: Option<Proc> = None;
    // "Resumir conversa parada" (see `IDLE_COMPACT_AFTER`): when the idle summary is due.
    let mut idle_due: Option<tokio::time::Instant> = None;
    // The setup of the conversation's processes; `compact` needs the same to hit the cache.
    macro_rules! pick {
        ($compacting:expr) => {
            Pick {
                model: model.as_deref(),
                autocompact: autocompact.as_deref(),
                effort: effort.as_deref(),
                terse,
                auto,
                lean: lean
                    .as_ref()
                    .zip(lean_dir.as_deref())
                    .map(|((m, s), d)| (m.as_slice(), *s, d)),
                compacting: $compacting,
                web,
            }
        };
    }

    loop {
        // Between turns the process keeps talking when a background subagent runs: its progress,
        // its permission requests, and the turn Claude starts by itself when it finishes. Read
        // here, or it would pile up and be taken for the reply to the next prompt.
        let cmd = match proc.as_mut() {
            Some(p) => tokio::select! {
                cmd = rx.recv() => cmd,
                line = p.lines.next_line() => {
                    match line {
                        Ok(Some(line)) => {
                            // Not idle while a background subagent works.
                            idle_due = idle_due.map(|_| tokio::time::Instant::now() + IDLE_COMPACT_AFTER);
                            let mut idle = Turn::default();
                            if let Line::End(ev) = handle(&out, &line, &mut idle, &mut session_id, &ctx, &mut p.agents) {
                                out.emit(ev);
                            }
                        }
                        _ => proc = None,
                    }
                    continue;
                }
                Some(reply) = answers_rx.recv() => {
                    if p.send(&reply).await.is_err() {
                        proc = None;
                    }
                    continue;
                }
                () = tokio::time::sleep_until(idle_due.unwrap_or_else(tokio::time::Instant::now)),
                    if idle_due.is_some() =>
                {
                    idle_due = None;
                    let used = out.context_used();
                    if let Some(id) = session_id.as_deref()
                        && used >= IDLE_COMPACT_MIN
                        && !out.near_limit()
                    {
                        // Its context is from before the summary, and two processes on one
                        // session is asking for trouble; the next prompt resumes the summary.
                        proc = None;
                        let rtk = rtk.as_ref().filter(|_| rtk_on);
                        if let Ok(post) =
                            compact(&ctx.cwd, id, pick!(true), code, home.as_deref(), rtk).await
                        {
                            out.compacted(post);
                            out.emit(ChatEvent::Compacted { used });
                        }
                    }
                    continue;
                }
            },
            None => rx.recv().await,
        };
        let Some(cmd) = cmd else {
            return;
        };
        if let Command::Compact(done) = cmd {
            let r = match session_id.as_deref() {
                Some(id) => {
                    // As for the idle summary: the next prompt resumes whatever the session holds.
                    proc = None;
                    let rtk = rtk.as_ref().filter(|_| rtk_on);
                    compact(&ctx.cwd, id, pick!(true), code, home.as_deref(), rtk).await
                }
                None => Err("nothing to summarize yet".to_owned()),
            };
            if let Ok(post) = r {
                out.compacted(post);
                idle_due = None;
            }
            let _ = done.send(r);
            continue;
        }
        let Command::Prompt {
            text,
            model: wanted,
            autocompact: wanted_compact,
            effort: wanted_effort,
            terse: wanted_terse,
            rtk: wanted_rtk,
            auto: wanted_auto,
            lean: wanted_lean,
            mcps,
            no_subagents,
            attachments,
            idle_compact,
            web: wanted_web,
        } = cmd
        else {
            continue; // nothing running to cancel
        };
        // `--model`, `--effort` and `--autocompact` are fixed per process: restart it, and
        // `--resume` keeps the conversation.
        if !lean_set {
            lean_set = true;
            lean = (code && wanted_lean).then_some((mcps, !no_subagents));
        }
        // The terse prompt and the rtk hook are fixed per process the same way.
        let wanted_rtk = wanted_rtk && rtk.is_some();
        // Chat has no tools to approve: the switch must not restart its process.
        let wanted_auto = wanted_auto && code;
        // Código has its own tools and instructions.
        let wanted_web = wanted_web && !code;
        if wanted != model
            || wanted_compact != autocompact
            || wanted_effort != effort
            || wanted_terse != terse
            || wanted_rtk != rtk_on
            || wanted_auto != auto
            || wanted_web != web
        {
            model = wanted;
            autocompact = wanted_compact;
            effort = wanted_effort;
            terse = wanted_terse;
            rtk_on = wanted_rtk;
            auto = wanted_auto;
            web = wanted_web;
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
        let mut msg = json!({ "type": "user", "message": { "role": "user", "content": content } });
        // After regenerate, edit or rewind the session resumes at the reply before the cut
        // (`Store::truncate`). Read when a process starts, until a turn from it succeeds: after
        // that, a plain `--resume` continues the branch that turn began.
        let mut at: Option<String> = None;
        // Runs twice only when that resume point turns out to be gone.
        let end = loop {
            // A process that died between turns only shows it when written to: start a new one
            // with `--resume` and try once more before giving up.
            let mut sent = false;
            let mut spawn_error = None;
            for _ in 0..2 {
                if proc.is_none() {
                    at = session_id.as_ref().and_then(|_| out.resume_point());
                    match spawn(
                        &ctx.cwd,
                        session_id.as_deref(),
                        at.as_deref(),
                        pick!(false),
                        code,
                        home.as_deref(),
                        rtk.as_ref().filter(|_| rtk_on),
                    ) {
                        Ok(mut p) => {
                            p.out = Some(out.clone());
                            proc = Some(p);
                        }
                        Err(message) => {
                            spawn_error = Some(message);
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
            // Every failure must end the turn with an error, or the UI waits for it forever.
            if !sent {
                break ChatEvent::error(
                    spawn_error
                        .unwrap_or_else(|| "could not send the message to `claude`".to_owned()),
                );
            }
            let p = proc.as_mut().expect("message was just sent");

            let mut turn = Turn::default();
            let mut dead = false;
            let end = loop {
                tokio::select! {
                    line = p.lines.next_line() => match line {
                        Ok(Some(line)) => {
                            if let Line::End(ev) = handle(&out, &line, &mut turn, &mut session_id, &ctx, &mut p.agents) {
                                break ev;
                            }
                        }
                        // stdout closed mid-turn: the process died, and stderr says why.
                        _ => {
                            dead = true;
                            break ChatEvent::error(p.death_note().await);
                        }
                    },
                    // The user's answer to a permission request, for the process to go on.
                    Some(reply) = answers_rx.recv() => {
                        if p.send(&reply).await.is_err() {
                            dead = true;
                            break ChatEvent::error(p.death_note().await);
                        }
                    }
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
            if at.take().is_some() {
                // Compacted away, or from an older session: the CLI refused before any request
                // and exits. The same prompt goes to a fresh session with the chat's text (which
                // drops the point along with the session).
                if missing_point(&end) {
                    proc = None;
                    session_id = None;
                    let text = out.restart_from_text(text.clone());
                    match crate::attach::claude_content(&text, &attachments) {
                        Ok(c) => {
                            msg = json!({ "type": "user", "message": { "role": "user", "content": c } });
                        }
                        Err(message) => {
                            break ChatEvent::Error {
                                message,
                                auth: false,
                            };
                        }
                    }
                    continue;
                }
                if matches!(end, ChatEvent::Done { .. }) {
                    out.resumed();
                } else {
                    // The turn may have failed before the CLI wrote anything at the point (the
                    // process died on its way up): a plain `--resume` would then bring back the
                    // turns the user cut. The point stays, and the next try starts from it in a
                    // new process.
                    proc = None;
                }
            }
            break end;
        };
        out.emit(end);
        idle_due = idle_compact.then(|| tokio::time::Instant::now() + IDLE_COMPACT_AFTER);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_gets_web_tools_only_when_asked() {
        let bare = chat_args(true, false);
        let at = |a: &[String], k: &str| a.iter().position(|x| x == k).map(|i| a[i + 1].clone());
        assert_eq!(at(&bare, "--tools").as_deref(), Some(""));
        assert_eq!(at(&bare, "--allowedTools"), None);
        let web = chat_args(true, true);
        assert_eq!(at(&web, "--tools").as_deref(), Some("WebSearch"));
        assert_eq!(at(&web, "--allowedTools").as_deref(), Some("WebSearch"));
        assert!(
            at(&web, "--system-prompt")
                .unwrap()
                .starts_with(CHAT_PROMPT)
        );
    }

    #[test]
    fn subagents_are_tracked_until_they_end() {
        let mut agents = HashSet::new();
        let line = |agents: &mut HashSet<String>, v: Value| {
            track(agents, &agent_event(&v).expect("a task event"));
        };
        line(
            &mut agents,
            json!({ "subtype": "task_started", "task_id": "a",
            "task_type": "local_agent", "description": "review" }),
        );
        line(
            &mut agents,
            json!({ "subtype": "task_updated", "task_id": "sh",
            "patch": { "status": "running" } }),
        );
        line(
            &mut agents,
            json!({ "subtype": "task_progress", "task_id": "a", "description": "reading" }),
        );
        assert_eq!(agents, HashSet::from(["a".to_owned()]));
        line(
            &mut agents,
            json!({ "subtype": "task_notification", "task_id": "a", "status": "completed" }),
        );
        assert!(agents.is_empty());
    }

    #[test]
    fn a_gone_resume_point_is_told_apart_from_other_errors() {
        // As claude 2.1.334 refuses an unknown `--resume-session-at` id.
        let refused = json!({
            "type": "result", "subtype": "error_during_execution", "is_error": true,
            "errors": ["No message found with message.uuid of: 00000000-0000-0000-0000-000000000000"],
        });
        assert!(missing_point(&ChatEvent::error(error_text(&refused))));
        let failed = json!({ "type": "result", "is_error": true, "result": "API Error: 500" });
        assert_eq!(error_text(&failed), "API Error: 500");
        assert!(!missing_point(&ChatEvent::error(error_text(&failed))));
        assert_eq!(
            error_text(&json!({ "is_error": true })),
            "Claude ended with an error"
        );
    }

    #[test]
    fn effort_only_passes_levels_the_cli_knows() {
        for l in ["low", "medium", "high", "xhigh", "max"] {
            assert_eq!(effort_level(l), Some(l));
        }
        assert_eq!(effort_level(""), None);
        assert_eq!(effort_level("ultra"), None);
    }

    fn input() -> Value {
        json!({ "file_path": "/p/src/a.rs", "old_string": "x", "new_string": "y" })
    }

    #[test]
    fn allow_returns_the_input_and_deny_a_message() {
        let r = permission_reply("r1", Some("allow"), &input(), &json!([]));
        assert_eq!(r["type"], "control_response");
        assert_eq!(r["response"]["request_id"], "r1");
        assert_eq!(r["response"]["response"]["behavior"], "allow");
        assert_eq!(r["response"]["response"]["updatedInput"], input());
        assert!(r["response"]["response"]["updatedPermissions"].is_null());

        for choice in [Some("deny"), None, Some("anything else")] {
            let r = permission_reply("r2", choice, &input(), &json!([]));
            assert_eq!(r["response"]["response"]["behavior"], "deny");
            assert!(r["response"]["response"]["message"].is_string());
        }
    }

    #[test]
    fn allow_always_passes_the_suggested_rules_back() {
        let rules = json!([{ "type": "setMode", "mode": "acceptEdits", "destination": "session" }]);
        let r = permission_reply("r", Some("allow_always"), &input(), &rules);
        assert_eq!(r["response"]["response"]["updatedPermissions"], rules);
    }

    #[test]
    fn always_is_offered_only_with_a_suggestion() {
        let kinds = |s: &Value| -> Vec<String> {
            permission_prompt("Edit", &input(), s, Path::new("/p"))
                .options
                .into_iter()
                .map(|o| o.id)
                .collect()
        };
        assert_eq!(kinds(&json!([])), ["allow", "deny"]);
        assert_eq!(
            kinds(&json!([{ "type": "setMode" }])),
            ["allow", "allow_always", "deny"]
        );
    }

    #[test]
    fn edit_prompt_shows_a_diff_with_a_project_relative_path() {
        let p = permission_prompt("Edit", &input(), &json!([]), Path::new("/p"));
        assert_eq!(p.title, "Edit file src/a.rs");
        let d = p.diff.unwrap();
        assert_eq!((d.old.as_deref(), d.new.as_str()), (Some("x"), "y"));
    }

    #[test]
    fn bash_prompt_shows_the_command() {
        let p = permission_prompt(
            "Bash",
            &json!({ "command": "cargo test" }),
            &json!([]),
            Path::new("/p"),
        );
        assert_eq!(p.detail.as_deref(), Some("cargo test"));
        assert_eq!(p.tool, "execute");
    }

    #[test]
    fn tool_rows_are_short_and_relative() {
        let (t, k) = tool_row(
            "Read",
            &json!({ "file_path": "/p/src/main.rs" }),
            Path::new("/p"),
        );
        assert_eq!((t.as_str(), k), ("Reading src/main.rs", "read"));
        let (t, _) = tool_row(
            "Bash",
            &json!({ "command": "cargo test\necho" }),
            Path::new("/p"),
        );
        assert_eq!(t, "Running cargo test");
    }
}
