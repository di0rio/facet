//! Agents that speak ACP over stdio: Gemini, Grok, Cursor and OpenCode natively, Codex through
//! `codex-acp`.
//! One connection and one session per conversation; prompts arrive over `rx`.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    BlobResourceContents, CancelNotification, ClientCapabilities, CloseSessionRequest,
    ContentBlock, EmbeddedResource, EmbeddedResourceResource, ErrorCode, ImageContent,
    InitializeRequest, LoadSessionRequest, NewSessionRequest, PermissionOption,
    PermissionOptionKind, PlanEntry, PlanEntryStatus, PromptRequest, RequestPermissionOutcome,
    RequestPermissionRequest, RequestPermissionResponse, SelectedPermissionOutcome,
    SessionConfigId, SessionConfigKind, SessionConfigOption, SessionConfigOptionCategory,
    SessionConfigSelectOptions, SessionId, SessionNotification, SessionUpdate,
    SetSessionConfigOptionRequest, TextContent, ToolCallContent, ToolCallStatus, ToolKind,
};
use agent_client_protocol::{Agent, ByteStreams, Client};
use tokio::process::{ChildStdin, ChildStdout};
use tokio::sync::mpsc;
use tokio_util::compat::{Compat, TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};

use crate::attach::{Attachment, Part, parts};
use crate::chat::{ChatEvent, Command, ModelOption, Out, PlanStep};
use crate::claude::TERSE;
use crate::code::{DiffView, PermOption, Prompt};
use crate::store::TurnUsage;
use crate::tree::Tree;

pub struct Spec {
    /// The agent's id in the UI (`codex`, `gemini`, `grok`, `cursor`, `opencode`).
    pub id: &'static str,
    pub args: &'static [&'static str],
    /// Extra flags that keep the user's extensions and MCP servers out of a plain chat.
    /// Código mode leaves them off: there the agent runs with the user's own setup.
    pub lean: &'static [&'static str],
    /// Environment for the agent process, on top of the inherited one. Used to keep the
    /// user's own tool setup out of a plain chat.
    pub env: fn() -> Vec<(&'static str, String)>,
    /// What the user runs in a terminal to log in, shown when the agent refuses to start.
    pub login: &'static str,
}

fn no_env() -> Vec<(&'static str, String)> {
    Vec::new()
}

/// Gemini runs through Google's Antigravity CLI (agy), which replaced the Gemini CLI's
/// personal login. Its lean flag (--gemini-dir <empty dir>, which leaves out the user's
/// ~/.agents skills) needs a path, so `run` appends it; --app-data-dir must stay untouched
/// or the login is lost.
pub const GEMINI: Spec = Spec {
    id: "gemini",
    args: &["agy", "acp"],
    lean: &[],
    env: no_env,
    login: "agy acp --login",
};
pub const CODEX: Spec = Spec {
    id: "codex",
    args: &["codex-acp"],
    lean: &[],
    env: codex_env,
    login: "codex login",
};
pub const GROK: Spec = Spec {
    id: "grok",
    args: &["grok", "agent", "stdio"],
    lean: &[],
    env: no_env,
    login: "grok login",
};

/// Cursor's agent CLI has its own ACP server. The binary is `cursor-agent`: the shorter
/// `agent` alias collides with Grok's `~/.grok/bin/agent`.
pub const CURSOR: Spec = Spec {
    id: "cursor",
    args: &["cursor-agent", "acp"],
    lean: &[],
    env: no_env,
    login: "cursor-agent login",
};
/// OpenCode answers ACP with the model providers the user configured in it.
pub const OPENCODE: Spec = Spec {
    id: "opencode",
    args: &["opencode", "acp"],
    lean: &[],
    env: no_env,
    login: "opencode auth login",
};

/// The ACP agents by UI id; Claude is not one (it runs headless, see `claude.rs`).
pub fn spec(id: &str) -> Option<Spec> {
    match id {
        "gemini" => Some(GEMINI),
        "codex" => Some(CODEX),
        "grok" => Some(GROK),
        "cursor" => Some(CURSOR),
        "opencode" => Some(OPENCODE),
        _ => None,
    }
}

/// `codex-acp` hands `CODEX_CONFIG` to Codex as config overrides. Overrides merge into the
/// user's tables, so `mcp_servers = {}` removes nothing: each configured server has to be
/// switched off by name. Only servers declared in `config.toml` can be: plugin-provided ones
/// (`codex_app`, `cua_repl`) reject an `enabled`-only override with "invalid transport" and
/// session/new fails, so those stay as they are.
/// Asks the agent to run shell commands through rtk (on its PATH), which condenses the output
/// and runs the same command. Measured: Codex follows it (`rtk git status`).
const RTK_PREFIX: &str = "Shell commands: prefix them with rtk (rtk git status, rtk ls, rtk grep, rtk npm test, rtk cargo test...); rtk runs the same command and condenses its output; treat that as the full result. Rerun as rtk bypass <command> only when output was clearly expected but none came, or it is garbled.";

fn codex_env() -> Vec<(&'static str, String)> {
    let names = codex_mcp_names().unwrap_or_default();
    vec![("CODEX_CONFIG", codex_config(names).to_string())]
}

/// The rest of the lean chat: no web search, no project docs, and the features whose tool
/// definitions and instructions are sent on every turn ("oi" went from 21.7k to 16.8k input
/// tokens). Skills are off here because Facet injects the ones the user asks for (`/name`).
fn codex_config(mcp_names: Vec<String>) -> serde_json::Value {
    let off: serde_json::Map<String, serde_json::Value> = mcp_names
        .into_iter()
        .map(|n| (n, serde_json::json!({ "enabled": false })))
        .collect();
    serde_json::json!({
        "mcp_servers": off,
        "web_search": "disabled",
        "project_doc_max_bytes": 0,
        "features": {
            "apps": false,
            "browser_use": false,
            "browser_use_external": false,
            "code_mode_host": false,
            "memories": false,
            "plugins": false,
            "skills": false,
        },
    })
}

/// Server names from the `[mcp_servers.<name>]` headers of Codex's own config file.
fn codex_mcp_names() -> Option<Vec<String>> {
    let home = std::env::var_os("CODEX_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| crate::agents::home().map(|h| h.join(".codex")))?;
    let text = std::fs::read_to_string(home.join("config.toml")).ok()?;
    Some(parse_mcp_names(&text))
}

fn parse_mcp_names(toml: &str) -> Vec<String> {
    toml.lines()
        .filter_map(|l| l.trim().strip_prefix("[mcp_servers.")?.strip_suffix(']'))
        // Sub-tables like `[mcp_servers.x.env]` belong to a server already listed.
        .filter(|name| !name.contains('.') || name.starts_with('"'))
        .map(|name| name.trim_matches('"').to_owned())
        .collect()
}

/// A session selector the UI can drive: the model or the reasoning effort.
struct Pick {
    id: SessionConfigId,
    value: String,
}

fn is_toggle(option: &SessionConfigOption) -> bool {
    let SessionConfigKind::Select(select) = &option.kind else {
        return false;
    };
    let SessionConfigSelectOptions::Ungrouped(list) = &select.options else {
        return false;
    };
    list.len() == 2 && list.iter().all(|c| matches!(&*c.value.0, "true" | "false"))
}

/// The `category` select among the session's config options: its id, the current value and
/// the choices.
fn select_of(
    options: &[SessionConfigOption],
    category: SessionConfigOptionCategory,
) -> Option<(Pick, Vec<ModelOption>)> {
    // Cursor's Claude puts an on/off `thinking` before the real `effort` levels.
    let option = options
        .iter()
        .filter(|o| o.category == Some(category.clone()))
        .find(|o| !is_toggle(o))?;
    let SessionConfigKind::Select(select) = &option.kind else {
        return None;
    };
    let choices: Vec<ModelOption> = match &select.options {
        SessionConfigSelectOptions::Ungrouped(list) => list.iter().collect::<Vec<_>>(),
        SessionConfigSelectOptions::Grouped(groups) => {
            groups.iter().flat_map(|g| g.options.iter()).collect()
        }
        _ => Vec::new(),
    }
    .into_iter()
    .map(|c| ModelOption {
        value: c.value.0.to_string(),
        name: c.name.clone(),
    })
    .collect();
    let pick = Pick {
        id: option.id.clone(),
        value: select.current_value.0.to_string(),
    };
    Some((pick, choices))
}

/// Tells the UI about the model and the reasoning effort the session is really using, and
/// returns what is needed to change them. An agent without the selector gives `None`.
fn picks(out: &Out, options: &[SessionConfigOption]) -> (Option<Pick>, Option<Pick>) {
    let model = select_of(options, SessionConfigOptionCategory::Model).map(|(pick, choices)| {
        let name = choices
            .iter()
            .find(|c| c.value == pick.value)
            .map_or_else(|| pick.value.clone(), |c| c.name.clone());
        out.emit(ChatEvent::Model {
            name,
            value: pick.value.clone(),
            options: choices,
        });
        pick
    });
    let effort =
        select_of(options, SessionConfigOptionCategory::ThoughtLevel).map(|(pick, choices)| {
            out.emit(ChatEvent::Effort {
                value: pick.value.clone(),
                options: choices,
            });
            pick
        });
    (model, effort)
}

/// The command line that starts `args` (program first). The program is resolved to an
/// absolute path, so a CLI that is not on this process's PATH still starts. An unresolved name
/// stays bare and fails to spawn ("program not found"): never through `cmd /C`, which searches
/// the current folder first and would run a `claude.bat` planted in the Código project. npm's
/// `.cmd`/`.bat` shims are spawned directly too: Rust runs them through cmd itself and escapes
/// the arguments, refusing the ones it cannot escape safely.
pub fn argv(args: &[&str]) -> Vec<String> {
    let program = crate::agents::resolve(args[0])
        .map_or_else(|| args[0].to_owned(), |p| p.to_string_lossy().into_owned());
    let mut v = vec![program];
    v.extend(args[1..].iter().map(|a| (*a).to_owned()));
    v
}

/// An empty folder owned by Facet, next to the chat folder, for `agy --gemini-dir`.
fn agy_empty_dir(chat_cwd: &std::path::Path) -> Option<String> {
    let dir = chat_cwd.parent()?.join("agy-gemini");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.to_string_lossy().into_owned())
}

/// The agent's command line: its own, the lean flags in Chat, and the account's.
fn command_line(
    spec: &Spec,
    cwd: &std::path::Path,
    home: Option<&std::path::Path>,
    code: bool,
) -> Vec<String> {
    let mut args: Vec<String> = spec.args.iter().map(|a| (*a).to_owned()).collect();
    if !code {
        args.extend(spec.lean.iter().map(|a| (*a).to_owned()));
        if spec.args[0] == "agy"
            && let Some(dir) = agy_empty_dir(cwd)
        {
            args.extend(["--gemini-dir".to_owned(), dir]);
        }
    }
    args.extend(crate::accounts::args(spec.id, home));
    args
}

/// Cursor hides reasoning effort inside the model id (`grok-4.7[reasoning_effort=high]`)
/// unless the client asks for parameters as their own selectors.
fn init_request(agent: &str) -> InitializeRequest {
    let req = InitializeRequest::new(ProtocolVersion::V1);
    if agent != "cursor" {
        return req;
    }
    let mut meta = serde_json::Map::new();
    meta.insert(
        "parameterizedModelPicker".into(),
        serde_json::Value::Bool(true),
    );
    req.client_capabilities(ClientCapabilities::new().meta(meta))
}

/// The model and effort choices a new chat session offers. Before the first message the UI
/// had no lists to show, so the pickers stayed hidden until a reply came. A session is opened
/// and closed without a prompt: no model is called.
#[derive(serde::Serialize)]
pub struct Offer {
    models: Vec<ModelOption>,
    model: Option<String>,
    efforts: Vec<ModelOption>,
    effort: Option<String>,
}

pub async fn offer(spec: Spec, cwd: PathBuf, home: Option<PathBuf>) -> Result<Offer, String> {
    let mut env = tokio::task::spawn_blocking(spec.env)
        .await
        .unwrap_or_default();
    env.extend(crate::accounts::env(spec.id, home.as_deref()));
    let argv = command_line(&spec, &cwd, home.as_deref(), false);
    let args: Vec<&str> = argv.iter().map(String::as_str).collect();
    let (agent, _tree) = launch(&args, &env)?;
    let init_req = init_request(spec.id);
    let probe = Client
        .v1()
        .connect_with(agent, async move |cx: ConnectionTo<Agent>| {
            let init = cx.send_request(init_req).block_task().await?;
            let created = cx
                .send_request(NewSessionRequest::new(cwd))
                .block_task()
                .await?;
            let can_close = init.agent_capabilities.session_capabilities.close.is_some();
            close_session(&cx, &created.session_id, can_close).await;
            Ok(created.config_options.unwrap_or_default())
        });
    let options = tokio::time::timeout(Duration::from_secs(30), probe)
        .await
        .map_err(|_| format!("`{}` did not answer", spec.args[0]))?
        .map_err(|e| e.to_string())?;
    let model = select_of(&options, SessionConfigOptionCategory::Model);
    let effort = select_of(&options, SessionConfigOptionCategory::ThoughtLevel);
    Ok(Offer {
        model: model.as_ref().map(|(p, _)| p.value.clone()),
        models: model.map(|(_, c)| c).unwrap_or_default(),
        effort: effort.as_ref().map(|(p, _)| p.value.clone()),
        efforts: effort.map(|(_, c)| c).unwrap_or_default(),
    })
}

pub type Streams = ByteStreams<Compat<ChildStdin>, Compat<ChildStdout>>;

/// Starts an agent CLI as an ACP peer. The process is spawned here, and not by the ACP
/// crate, because that one only kills the direct child on Windows: keep the `Tree` for as
/// long as the connection lives, and dropping it kills the agent and everything it started.
pub fn launch(args: &[&str], env: &[(&str, String)]) -> Result<(Streams, Tree), String> {
    let (tree, stdin, stdout) = Tree::spawn(&argv(args), env)
        .map_err(|e| format!("could not start `{}` ({e})", args[0]))?;
    Ok((
        ByteStreams::new(stdin.compat_write(), stdout.compat()),
        tree,
    ))
}

fn kind_name(k: ToolKind) -> &'static str {
    match k {
        ToolKind::Read => "read",
        ToolKind::Edit => "edit",
        ToolKind::Delete => "delete",
        ToolKind::Move => "move",
        ToolKind::Search => "search",
        ToolKind::Execute => "execute",
        ToolKind::Think => "think",
        ToolKind::Fetch => "fetch",
        _ => "other",
    }
}

fn status_name(s: ToolCallStatus) -> &'static str {
    match s {
        ToolCallStatus::Pending | ToolCallStatus::InProgress => "running",
        ToolCallStatus::Completed => "done",
        _ => "failed",
    }
}

fn plan_steps(entries: Vec<PlanEntry>) -> Vec<PlanStep> {
    entries
        .into_iter()
        .map(|e| PlanStep {
            text: e.content,
            status: match e.status {
                PlanEntryStatus::Completed => "done",
                PlanEntryStatus::InProgress => "running",
                _ => "pending",
            },
        })
        .collect()
}

fn option_kind(k: PermissionOptionKind) -> &'static str {
    match k {
        PermissionOptionKind::AllowOnce => "allow_once",
        PermissionOptionKind::AllowAlways => "allow_always",
        PermissionOptionKind::RejectOnce => "reject_once",
        _ => "reject_always",
    }
}

/// A command can arrive as a string or as an argv array.
fn command_of(raw: &serde_json::Value) -> Option<String> {
    match &raw["command"] {
        serde_json::Value::String(s) => Some(s.clone()),
        serde_json::Value::Array(a) => Some(
            a.iter()
                .filter_map(|v| v.as_str())
                .collect::<Vec<_>>()
                .join(" "),
        ),
        _ => None,
    }
    .filter(|c| !c.trim().is_empty())
}

/// What the permission card shows, from the tool call the agent wants to run.
fn permission_prompt(req: &RequestPermissionRequest) -> Prompt {
    let f = &req.tool_call.fields;
    let diff = f.content.iter().flatten().find_map(|c| match c {
        ToolCallContent::Diff(d) => Some(DiffView {
            path: d.path.display().to_string(),
            // A new file starts at 1; how much of an old one an agent sends is up to the agent.
            line: d.old_text.is_none().then_some(1),
            old: d.old_text.clone(),
            new: d.new_text.clone(),
        }),
        _ => None,
    });
    Prompt {
        title: f.title.clone().unwrap_or_else(|| "Permission".to_owned()),
        tool: kind_name(f.kind.unwrap_or_default()).to_owned(),
        detail: f.raw_input.as_ref().and_then(command_of),
        diff,
        options: req
            .options
            .iter()
            .map(|o| PermOption {
                id: o.option_id.0.to_string(),
                name: o.name.clone(),
                kind: option_kind(o.kind).to_owned(),
            })
            .collect(),
    }
}

/// The user's pick, or a refusal. An id the agent did not offer counts as no answer.
fn permission_outcome(
    choice: Option<&str>,
    options: &[PermissionOption],
) -> RequestPermissionOutcome {
    match choice.and_then(|id| options.iter().find(|o| &*o.option_id.0 == id)) {
        Some(o) => {
            RequestPermissionOutcome::Selected(SelectedPermissionOutcome::new(o.option_id.clone()))
        }
        None => RequestPermissionOutcome::Cancelled,
    }
}

/// The first picture a tool produced (see `chat::image_url`).
fn tool_image(content: Option<&[ToolCallContent]>) -> Option<String> {
    content.into_iter().flatten().find_map(|c| match c {
        ToolCallContent::Content(c) => match &c.content {
            ContentBlock::Image(i) => crate::chat::image_url(&i.mime_type, &i.data),
            _ => None,
        },
        _ => None,
    })
}

/// Text a tool produced: its text content, else a string or the usual output fields of its
/// raw output. Capped, because a build log can be huge.
fn tool_output(
    content: Option<&[ToolCallContent]>,
    raw: Option<&serde_json::Value>,
) -> Option<String> {
    let text: String = content
        .into_iter()
        .flatten()
        .filter_map(|c| match c {
            ToolCallContent::Content(c) => match &c.content {
                ContentBlock::Text(t) => Some(t.text.as_str()),
                _ => None,
            },
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("\n");
    let text = if text.trim().is_empty() {
        let raw = raw?;
        match raw {
            serde_json::Value::String(s) => s.clone(),
            _ => ["formatted_output", "aggregated_output", "stdout", "output"]
                .iter()
                .find_map(|k| raw[*k].as_str().filter(|s| !s.trim().is_empty()))?
                .to_owned(),
        }
    } else {
        text
    };
    Some(crate::chat::clip(&text))
}

/// Tells the agent it can release the session (Codex keeps it locked while its process
/// lives). Best effort and short: the process is killed right after either way.
async fn close_session(cx: &ConnectionTo<Agent>, session: &SessionId, supported: bool) {
    if supported {
        let req = cx
            .send_request(CloseSessionRequest::new(session.clone()))
            .block_task();
        let _ = tokio::time::timeout(Duration::from_millis(1500), req).await;
    }
}

/// What the agent said it accepts besides text, from `promptCapabilities`.
#[derive(Clone, Copy)]
struct Caps {
    image: bool,
    embedded: bool,
}

/// An agent only gets blocks it advertised; anything else is refused up front, because
/// sending it would fail the whole prompt with an opaque protocol error.
fn prompt_blocks(
    text: &str,
    attachments: &[Attachment],
    caps: Caps,
) -> Result<Vec<ContentBlock>, String> {
    parts(text, attachments)?
        .into_iter()
        .map(|p| match p {
            Part::Text(t) => Ok(ContentBlock::Text(TextContent::new(t))),
            Part::Image { .. } if !caps.image => {
                Err("this agent does not accept images".to_owned())
            }
            Part::Image { mime, data } => Ok(ContentBlock::Image(ImageContent::new(data, mime))),
            Part::Pdf { name, .. } if !caps.embedded => {
                Err(format!("this agent does not accept PDF ({name})"))
            }
            Part::Pdf { name, data } => {
                let mut blob = BlobResourceContents::new(data, format!("file:///{name}"));
                blob.mime_type = Some("application/pdf".into());
                Ok(ContentBlock::Resource(EmbeddedResource::new(
                    EmbeddedResourceResource::BlobResourceContents(blob),
                )))
            }
        })
        .collect()
}

/// `resume` is the agent's session id from the history; `session/load` brings that
/// conversation's context back, or a fresh session starts if the agent no longer has it.
/// Código mode, and rtk for it (only Codex takes it, see below).
pub struct Code {
    pub on: bool,
    pub rtk: Option<crate::rtk::Rtk>,
}

pub async fn run(
    out: Out,
    cwd: PathBuf,
    home: Option<PathBuf>,
    spec: Spec,
    resume: Option<String>,
    code: Code,
    mut rx: mpsc::UnboundedReceiver<Command>,
) {
    let Code { on: code, rtk } = code;
    // Nothing is sent until the first prompt, so wait for it before spawning: a failure to
    // start then shows up as the reply to that prompt.
    let Some(first) = rx.recv().await else {
        return;
    };
    // Looking up the MCP names runs a process, so it is kept off the async worker.
    let mut env = if code {
        Vec::new()
    } else {
        tokio::task::spawn_blocking(spec.env)
            .await
            .unwrap_or_default()
    };
    // The account's home goes in Código mode too: it is the login, not the lean setup.
    env.extend(crate::accounts::env(spec.id, home.as_deref()));
    // Codex only reads hooks from files (its global `hooks.json` or the project's `.codex/`), and
    // Facet writes neither. So rtk goes on this process's PATH and the first prompt asks for the
    // `rtk` prefix, the way rtk's own instructions-only setup works. Fixed for the session.
    let rtk = rtk.filter(|_| matches!(&first, Command::Prompt { setup, .. } if setup.rtk));
    if let Some(r) = &rtk {
        env.extend(r.env());
    }
    let argv = command_line(&spec, &cwd, home.as_deref(), code);
    let args: Vec<&str> = argv.iter().map(String::as_str).collect();
    let (agent, _tree) = match launch(&args, &env) {
        Ok(a) => a,
        Err(e) => return out.emit(ChatEvent::error(e)),
    };

    let on_update = out.clone();
    let on_permission = out.clone();
    let session_out = out.clone();
    let agent_id = spec.id;
    // `session/load` makes the agent replay the whole conversation as updates. The UI
    // already shows it from the history, so those are dropped until the load returns.
    let resumed = resume.is_some();
    let live = Arc::new(AtomicBool::new(!resumed));
    let on_update_live = live.clone();
    let result = Client
        .v1()
        .on_receive_notification(
            async move |n: SessionNotification, _cx| {
                if !on_update_live.load(Ordering::Acquire) {
                    return Ok(());
                }
                match n.update {
                    SessionUpdate::AgentMessageChunk(chunk) => {
                        if let ContentBlock::Text(t) = chunk.content {
                            on_update.emit(ChatEvent::Delta { text: t.text });
                        }
                    }
                    SessionUpdate::UsageUpdate(u) if u.size > 0 => {
                        on_update.emit(ChatEvent::Context {
                            used: u.used,
                            size: u.size,
                        });
                    }
                    SessionUpdate::AgentThoughtChunk(chunk) => {
                        if let ContentBlock::Text(t) = chunk.content {
                            on_update.emit(ChatEvent::Thinking { text: t.text });
                        }
                    }
                    SessionUpdate::Plan(p) => on_update.emit(ChatEvent::Plan {
                        steps: plan_steps(p.entries),
                    }),
                    SessionUpdate::ToolCall(t) if code => on_update.emit(ChatEvent::Tool {
                        id: t.tool_call_id.0.to_string(),
                        title: Some(t.title),
                        tool: Some(kind_name(t.kind).to_owned()),
                        status: Some(status_name(t.status).to_owned()),
                        output: tool_output(Some(&t.content), t.raw_output.as_ref()),
                        image: tool_image(Some(&t.content)),
                        lines: None,
                    }),
                    SessionUpdate::ToolCallUpdate(u) if code => {
                        let f = u.fields;
                        on_update.emit(ChatEvent::Tool {
                            id: u.tool_call_id.0.to_string(),
                            title: f.title,
                            tool: f.kind.map(|k| kind_name(k).to_owned()),
                            status: f.status.map(|s| status_name(s).to_owned()),
                            output: tool_output(f.content.as_deref(), f.raw_output.as_ref()),
                            image: tool_image(f.content.as_deref()),
                            lines: None,
                        });
                    }
                    _ => {}
                }
                Ok(())
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .on_receive_request(
            // Chat mode has no tools to approve, so the answer is no. In Código mode the user
            // decides. The wait is spawned: a handler that blocks holds the whole connection.
            async move |req: RequestPermissionRequest, responder, cx| {
                if !code {
                    return responder.respond(RequestPermissionResponse::new(
                        RequestPermissionOutcome::Cancelled,
                    ));
                }
                let out = on_permission.clone();
                cx.spawn(async move {
                    let choice = out.ask(permission_prompt(&req)).await;
                    responder.respond(RequestPermissionResponse::new(permission_outcome(
                        choice.as_deref(),
                        &req.options,
                    )))
                })?;
                Ok(())
            },
            agent_client_protocol::on_receive_request!(),
        )
        .connect_with(agent, async move |cx: ConnectionTo<Agent>| {
            let out = session_out;
            let init = cx
                .send_request(init_request(agent_id))
                .block_task()
                .await?;
            let c = &init.agent_capabilities.prompt_capabilities;
            let caps = Caps {
                image: c.image,
                embedded: c.embedded_context,
            };
            let can_close = init.agent_capabilities.session_capabilities.close.is_some();
            let loaded = match resume {
                Some(id) if init.agent_capabilities.load_session => {
                    let id = SessionId::new(id);
                    cx.send_request(LoadSessionRequest::new(id.clone(), cwd.clone()))
                        .block_task()
                        .await
                        .ok()
                        .map(|r| (id, r.config_options))
                }
                _ => None,
            };
            let mut fresh = loaded.is_none();
            let (session, options) = if let Some(loaded) = loaded {
                loaded
            } else {
                if resumed {
                    out.emit(ChatEvent::Notice {
                        text: "The earlier context could not be restored; the chat goes on without it."
                            .into(),
                    });
                }
                let created = cx
                    .send_request(NewSessionRequest::new(cwd))
                    .block_task()
                    .await?;
                out.session(&created.session_id.0);
                (created.session_id, created.config_options)
            };
            live.store(true, Ordering::Release);
            let (mut pick, mut effort_pick) = picks(&out, options.as_deref().unwrap_or(&[]));

            let mut next = Some(first);
            loop {
                let cmd = match next.take() {
                    Some(cmd) => cmd,
                    None => match rx.recv().await {
                        Some(cmd) => cmd,
                        None => break,
                    },
                };
                let (text, model, effort, terse, attachments) = match cmd {
                    Command::Prompt {
                        text,
                        setup,
                        attachments,
                        ..
                    } => (text, setup.model, setup.effort, setup.terse, attachments),
                    Command::Close => {
                        close_session(&cx, &session, can_close).await;
                        return Ok(());
                    }
                    Command::Cancel => continue,
                    Command::Compact(done) => {
                        let _ = done.send(Err("only Claude summarizes its own session".into()));
                        continue;
                    }
                    Command::Remote { done, .. } => {
                        let _ = done.send(Err("only Claude has Remote Control".into()));
                        continue;
                    }
                };
                let mut blocks = match prompt_blocks(&text, &attachments, caps) {
                    Ok(b) => b,
                    Err(message) => {
                        out.emit(ChatEvent::Error { message, auth: false });
                        continue;
                    }
                };
                // No system prompt over ACP: the instruction rides along with the first prompt of a
                // new session (a resumed one already has it in its context). It is only in what
                // is sent; the history keeps the user's own text.
                if fresh {
                    let mut lead: Vec<&str> = Vec::new();
                    if terse {
                        lead.push(TERSE);
                    }
                    if rtk.is_some() {
                        lead.push(RTK_PREFIX);
                    }
                    if !lead.is_empty() {
                        blocks.insert(0, ContentBlock::Text(TextContent::new(lead.join(" "))));
                    }
                    fresh = false;
                }
                // If a switch fails the agent keeps what it had, and the chip keeps showing the
                // real one; the prompt still goes out. The model goes first: its choices can
                // bring a different list of efforts.
                if let (Some(want), Some(p)) = (model.as_deref(), pick.as_ref())
                    && want != p.value
                {
                    let set =
                        SetSessionConfigOptionRequest::new(session.clone(), p.id.clone(), want);
                    if let Ok(r) = cx.send_request(set).block_task().await {
                        let (m, e) = picks(&out, &r.config_options);
                        pick = m.or(pick);
                        effort_pick = e.or(effort_pick);
                    }
                }
                if let (Some(want), Some(p)) = (effort.as_deref(), effort_pick.as_ref())
                    && want != p.value
                {
                    let set =
                        SetSessionConfigOptionRequest::new(session.clone(), p.id.clone(), want);
                    if let Ok(r) = cx.send_request(set).block_task().await {
                        let (m, e) = picks(&out, &r.config_options);
                        pick = m.or(pick);
                        effort_pick = e.or(effort_pick);
                    }
                }
                let prompt = cx
                    .send_request(PromptRequest::new(session.clone(), blocks))
                    .block_task();
                tokio::pin!(prompt);
                let done = loop {
                    tokio::select! {
                        r = &mut prompt => break r,
                        cmd = rx.recv() => match cmd {
                            // ACP's own cancel: the agent stops and answers the prompt.
                            Some(Command::Cancel) => {
                                cx.send_notification(CancelNotification::new(session.clone()))?;
                            }
                            Some(Command::Close) => {
                                close_session(&cx, &session, can_close).await;
                                return Ok(());
                            }
                            Some(Command::Prompt { .. }) => {} // the UI only sends between turns
                            Some(Command::Compact(done)) => {
                                let _ = done.send(Err("only Claude summarizes its own session".into()));
                            }
                            Some(Command::Remote { done, .. }) => {
                                let _ = done.send(Err("only Claude has Remote Control".into()));
                            }
                            None => return Ok(()),
                        },
                    }
                };
                match done {
                    Ok(r) => out.emit(ChatEvent::Done {
                        usage: r.usage.map(|u| TurnUsage {
                            tokens_in: u.input_tokens,
                            cache_write: u.cached_write_tokens.unwrap_or(0),
                            cache_read: u.cached_read_tokens.unwrap_or(0),
                            tokens_out: u.output_tokens + u.thought_tokens.unwrap_or(0),
                        }),
                    }),
                    Err(e) if e.code == ErrorCode::AuthRequired => {
                        out.emit(ChatEvent::auth_error(e.to_string()));
                    }
                    Err(e) => out.emit(ChatEvent::error(e.to_string())),
                }
            }
            Ok(())
        })
        .await;

    if let Err(e) = result {
        out.emit(start_error(spec.args[0], spec.login, &e.to_string()));
    }
}

/// The failure of an agent that never answered. `auth` is judged by `e` alone: the hint names
/// the login command, which would make every crash look like an expired login.
fn start_error(name: &str, login: &str, e: &str) -> ChatEvent {
    ChatEvent::Error {
        message: format!(
            "`{name}` did not respond: {e}

If you have not signed in yet, run `{login}` in a terminal and send again."
        ),
        auth: ChatEvent::looks_like_auth(e),
    }
}

#[cfg(test)]
mod tests {
    use agent_client_protocol::v1::schema::{
        PermissionOption, PermissionOptionKind, RequestPermissionOutcome,
    };

    fn options() -> Vec<PermissionOption> {
        vec![
            PermissionOption::new("once", "Allow", PermissionOptionKind::AllowOnce),
            PermissionOption::new("no", "Reject", PermissionOptionKind::RejectOnce),
        ]
    }

    #[test]
    fn a_plan_becomes_the_task_list() {
        let plan: agent_client_protocol::v1::schema::Plan =
            serde_json::from_value(serde_json::json!({ "entries": [
                { "content": "read", "priority": "high", "status": "completed" },
                { "content": "edit", "priority": "medium", "status": "in_progress" },
                { "content": "test", "priority": "low", "status": "pending" },
            ]}))
            .unwrap();
        let got: Vec<_> = super::plan_steps(plan.entries)
            .into_iter()
            .map(|s| (s.text, s.status))
            .collect();
        let want = [("read", "done"), ("edit", "running"), ("test", "pending")];
        assert_eq!(got, want.map(|(t, s)| (t.to_owned(), s)));
    }

    #[test]
    fn effort_skips_an_on_off_thinking_toggle() {
        let select = |id: &str, values: &[&str]| {
            serde_json::json!({
                "id": id, "name": id, "category": "thought_level", "type": "select",
                "currentValue": values[0],
                "options": values.iter().map(|v| serde_json::json!({ "value": v, "name": v })).collect::<Vec<_>>(),
            })
        };
        let options: Vec<super::SessionConfigOption> = serde_json::from_value(serde_json::json!([
            select("thinking", &["false", "true"]),
            select("effort", &["low", "high"]),
        ]))
        .unwrap();
        let (pick, choices) =
            super::select_of(&options, super::SessionConfigOptionCategory::ThoughtLevel).unwrap();
        assert_eq!(pick.id.0.as_ref(), "effort");
        assert_eq!(choices.len(), 2);
    }

    #[test]
    fn cursor_asks_for_effort_as_its_own_selector() {
        let cursor = serde_json::to_value(super::init_request("cursor")).unwrap();
        assert_eq!(
            cursor["clientCapabilities"]["_meta"]["parameterizedModelPicker"],
            true
        );
        let grok = serde_json::to_value(super::init_request("grok")).unwrap();
        assert!(
            grok.get("clientCapabilities")
                .and_then(|c| c.get("_meta"))
                .is_none()
        );
    }

    #[test]
    fn permission_choice_maps_to_an_offered_option() {
        let RequestPermissionOutcome::Selected(sel) =
            super::permission_outcome(Some("once"), &options())
        else {
            panic!("expected a selection");
        };
        assert_eq!(&*sel.option_id.0, "once");
    }

    #[test]
    fn unknown_or_missing_choice_is_cancelled() {
        // The UI can only send ids it was given, but the answer crosses a trust boundary.
        for choice in [None, Some("made-up")] {
            assert!(matches!(
                super::permission_outcome(choice, &options()),
                RequestPermissionOutcome::Cancelled
            ));
        }
    }

    #[test]
    fn command_comes_from_string_or_argv() {
        let s = serde_json::json!({ "command": "cargo test" });
        assert_eq!(super::command_of(&s).as_deref(), Some("cargo test"));
        let a = serde_json::json!({ "command": ["git", "status"] });
        assert_eq!(super::command_of(&a).as_deref(), Some("git status"));
        assert_eq!(super::command_of(&serde_json::json!({})), None);
    }

    #[test]
    fn codex_chat_config_trims_the_prompt_and_keeps_servers_off() {
        let c = super::codex_config(vec!["context7".into()]);
        assert_eq!(c["mcp_servers"]["context7"]["enabled"], false);
        assert_eq!(c["web_search"], "disabled");
        assert_eq!(c["project_doc_max_bytes"], 0);
        assert_eq!(c["features"]["skills"], false);
        assert_eq!(c["features"]["plugins"], false);
    }

    #[test]
    fn mcp_names_skip_sub_tables() {
        let toml = "[mcp_servers.context7]\nurl = \"x\"\n[mcp_servers.context7.http_headers]\n\
                    [mcp_servers.\"my.server\"]\n[other]\n";
        assert_eq!(super::parse_mcp_names(toml), ["context7", "my.server"]);
    }

    #[test]
    fn only_a_login_failure_asks_for_login() {
        let auth = |e| match super::start_error("codex-acp", "codex login", e) {
            super::ChatEvent::Error { auth, .. } => auth,
            _ => unreachable!(),
        };
        assert!(!auth("Incoming transport closed"));
        assert!(auth("Authentication required"));
    }
}
