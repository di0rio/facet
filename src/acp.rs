//! Agents that speak ACP over stdio: Gemini and Grok natively, Codex through `codex-acp`.
//! One connection and one session per conversation; prompts arrive over `rx`.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    BlobResourceContents, CancelNotification, CloseSessionRequest, ContentBlock,
    EmbeddedResource, EmbeddedResourceResource, ErrorCode, ImageContent, InitializeRequest,
    LoadSessionRequest, NewSessionRequest, PromptRequest, RequestPermissionOutcome,
    RequestPermissionRequest, RequestPermissionResponse, SessionConfigId, SessionConfigKind,
    SessionConfigOption, SessionConfigOptionCategory, SessionConfigSelectOptions, SessionId,
    SessionNotification, SessionUpdate, SetSessionConfigOptionRequest, TextContent,
};
use agent_client_protocol::{Agent, ByteStreams, Client};
use tokio::process::{ChildStdin, ChildStdout};
use tokio::sync::mpsc;
use tokio_util::compat::{Compat, TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};

use crate::attach::{Attachment, Part, parts};
use crate::chat::{ChatEvent, Command, ModelOption, Out};
use crate::tree::Tree;

pub struct Spec {
    pub args: &'static [&'static str],
    /// Environment for the agent process, on top of the inherited one. Used to keep the
    /// user's own tool setup out of a plain chat.
    pub env: fn() -> Vec<(&'static str, String)>,
    /// What the user runs in a terminal to log in, shown when the agent refuses to start.
    pub login: &'static str,
}

fn no_env() -> Vec<(&'static str, String)> {
    Vec::new()
}

// `--extensions none` loads no extensions. `--allowed-mcp-server-names` must be non-empty
// (an empty name makes the CLI refuse to start), so it gets a name no server has: only servers
// on that list are used, which leaves the user's MCP servers out.
pub const GEMINI: Spec = Spec {
    args: &[
        "gemini",
        "--acp",
        "--extensions",
        "none",
        "--allowed-mcp-server-names",
        "facet-none",
    ],
    env: no_env,
    login: "gemini",
};
pub const CODEX: Spec = Spec {
    args: &["codex-acp"],
    env: codex_env,
    login: "codex login",
};
pub const GROK: Spec = Spec {
    args: &["grok", "agent", "stdio"],
    env: no_env,
    login: "grok login",
};

/// `codex-acp` hands `CODEX_CONFIG` to Codex as config overrides. Overrides merge into the
/// user's tables, so `mcp_servers = {}` removes nothing: each configured server has to be
/// switched off by name. Only servers declared in `config.toml` can be: plugin-provided ones
/// (`codex_app`, `cua_repl`) reject an `enabled`-only override with "invalid transport" and
/// session/new fails, so those stay as they are.
fn codex_env() -> Vec<(&'static str, String)> {
    let Some(names) = codex_mcp_names() else {
        return Vec::new();
    };
    let off: serde_json::Map<String, serde_json::Value> = names
        .into_iter()
        .map(|n| (n, serde_json::json!({ "enabled": false })))
        .collect();
    if off.is_empty() {
        return Vec::new();
    }
    vec![(
        "CODEX_CONFIG",
        serde_json::json!({ "mcp_servers": off }).to_string(),
    )]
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

/// The session's model selector, when the agent offers one.
struct ModelPick {
    id: SessionConfigId,
    value: String,
}

/// Finds the model option among the session's config options and tells the UI about it.
fn model_pick(out: &Out, options: &[SessionConfigOption]) -> Option<ModelPick> {
    let option = options
        .iter()
        .find(|o| o.category == Some(SessionConfigOptionCategory::Model))?;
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
    let value = select.current_value.0.to_string();
    let name = choices
        .iter()
        .find(|c| c.value == value)
        .map_or_else(|| value.clone(), |c| c.name.clone());
    out.emit(ChatEvent::Model {
        name,
        value: value.clone(),
        options: choices,
    });
    Some(ModelPick {
        id: option.id.clone(),
        value,
    })
}

/// The command line that starts `args` (program first). The program is resolved to an
/// absolute path, so a CLI that is not on this process's PATH still starts. Only npm's
/// `.cmd`/`.bat` shims need `cmd /C` on Windows, since CreateProcess won't run them directly;
/// an unresolved name goes through `cmd /C` too, so the shell's own error says what is missing.
pub fn argv(args: &[&str]) -> Vec<String> {
    let found = crate::agents::resolve(args[0]);
    let via_cmd = cfg!(windows)
        && found.as_ref().is_none_or(|p| {
            p.extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"))
        });
    let program = found.map_or_else(|| args[0].to_owned(), |p| p.to_string_lossy().into_owned());
    let mut v: Vec<String> = if via_cmd {
        vec!["cmd".into(), "/C".into()]
    } else {
        vec![]
    };
    v.push(program);
    v.extend(args[1..].iter().map(|a| (*a).to_owned()));
    v
}

pub type Streams = ByteStreams<Compat<ChildStdin>, Compat<ChildStdout>>;

/// Starts an agent CLI as an ACP peer. The process is spawned here, and not by the ACP
/// crate, because that one only kills the direct child on Windows: keep the `Tree` for as
/// long as the connection lives, and dropping it kills the agent and everything it started.
pub fn launch(args: &[&str], env: &[(&str, String)]) -> Result<(Streams, Tree), String> {
    let (tree, stdin, stdout) = Tree::spawn(&argv(args), env)
        .map_err(|e| format!("não consegui iniciar o `{}` ({e})", args[0]))?;
    Ok((
        ByteStreams::new(stdin.compat_write(), stdout.compat()),
        tree,
    ))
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
            Part::Image { .. } if !caps.image => Err("este agente não aceita imagens".to_owned()),
            Part::Image { mime, data } => Ok(ContentBlock::Image(ImageContent::new(data, mime))),
            Part::Pdf { name, .. } if !caps.embedded => {
                Err(format!("este agente não aceita PDF ({name})"))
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
pub async fn run(
    out: Out,
    cwd: PathBuf,
    spec: Spec,
    resume: Option<String>,
    mut rx: mpsc::UnboundedReceiver<Command>,
) {
    // Nothing is sent until the first prompt, so wait for it before spawning: a failure to
    // start then shows up as the reply to that prompt.
    let Some(first) = rx.recv().await else {
        return;
    };
    // Looking up the MCP names runs a process, so it is kept off the async worker.
    let env = tokio::task::spawn_blocking(spec.env)
        .await
        .unwrap_or_default();
    let (agent, _tree) = match launch(spec.args, &env) {
        Ok(a) => a,
        Err(e) => return out.emit(ChatEvent::error(e)),
    };

    let on_update = out.clone();
    let session_out = out.clone();
    // `session/load` makes the agent replay the whole conversation as updates. The UI
    // already shows it from the history, so those are dropped until the load returns.
    let resumed = resume.is_some();
    let live = Arc::new(AtomicBool::new(!resumed));
    let on_update_live = live.clone();
    let result = Client
        .v1()
        .on_receive_notification(
            async move |n: SessionNotification, _cx| {
                if on_update_live.load(Ordering::Acquire)
                    && let SessionUpdate::AgentMessageChunk(chunk) = n.update
                    && let ContentBlock::Text(t) = chunk.content
                {
                    on_update.emit(ChatEvent::Delta { text: t.text });
                }
                Ok(())
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .on_receive_request(
            // Tool permissions arrive in phase 4. Until there is a UI to ask the user,
            // the safe answer is no.
            async move |_req: RequestPermissionRequest, responder, _cx| {
                responder.respond(RequestPermissionResponse::new(
                    RequestPermissionOutcome::Cancelled,
                ))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .connect_with(agent, async move |cx: ConnectionTo<Agent>| {
            let out = session_out;
            let init = cx
                .send_request(InitializeRequest::new(ProtocolVersion::V1))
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
            let (session, options) = if let Some(loaded) = loaded {
                loaded
            } else {
                if resumed {
                    out.emit(ChatEvent::Notice {
                        text: "Não deu para recuperar o contexto anterior; a conversa continua sem ele."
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
            let mut pick = model_pick(&out, options.as_deref().unwrap_or(&[]));

            let mut next = Some(first);
            loop {
                let cmd = match next.take() {
                    Some(cmd) => cmd,
                    None => match rx.recv().await {
                        Some(cmd) => cmd,
                        None => break,
                    },
                };
                let (text, model, attachments) = match cmd {
                    Command::Prompt {
                        text,
                        model,
                        attachments,
                        ..
                    } => (text, model, attachments),
                    Command::Close => {
                        close_session(&cx, &session, can_close).await;
                        return Ok(());
                    }
                    Command::Cancel => continue,
                };
                let blocks = match prompt_blocks(&text, &attachments, caps) {
                    Ok(b) => b,
                    Err(message) => {
                        out.emit(ChatEvent::Error { message, auth: false });
                        continue;
                    }
                };
                if let (Some(want), Some(p)) = (model.as_deref(), pick.as_ref())
                    && want != p.value
                {
                    let set =
                        SetSessionConfigOptionRequest::new(session.clone(), p.id.clone(), want);
                    // If the switch fails the agent keeps its model, and the chip keeps
                    // showing the real one; the prompt still goes out.
                    if let Ok(r) = cx.send_request(set).block_task().await {
                        pick = model_pick(&out, &r.config_options).or(pick);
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
                            None => return Ok(()),
                        },
                    }
                };
                match done {
                    Ok(_) => out.emit(ChatEvent::Done { usage: None }),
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
        let name = spec.args[0];
        out.emit(ChatEvent::error(format!(
            "o `{name}` não respondeu: {e}

Se ainda não fez login, rode `{}` no terminal e envie de novo.",
            spec.login
        )));
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn mcp_names_skip_sub_tables() {
        let toml = "[mcp_servers.context7]\nurl = \"x\"\n[mcp_servers.context7.http_headers]\n\
                    [mcp_servers.\"my.server\"]\n[other]\n";
        assert_eq!(super::parse_mcp_names(toml), ["context7", "my.server"]);
    }
}
