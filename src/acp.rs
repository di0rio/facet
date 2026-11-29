//! Agents that speak ACP over stdio: Gemini and Grok natively, Codex through `codex-acp`.
//! One connection and one session per conversation; prompts arrive over `rx`.

use std::path::PathBuf;

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    BlobResourceContents, CancelNotification, ContentBlock, EmbeddedResource,
    EmbeddedResourceResource, ImageContent, InitializeRequest, NewSessionRequest, PromptRequest,
    RequestPermissionOutcome, RequestPermissionRequest, RequestPermissionResponse, SessionConfigId,
    SessionConfigKind, SessionConfigOption, SessionConfigOptionCategory,
    SessionConfigSelectOptions, SessionNotification, SessionUpdate, SetSessionConfigOptionRequest,
    TextContent,
};
use agent_client_protocol::{AcpAgent, Agent, Client};
use tokio::sync::mpsc;

use crate::attach::{Attachment, Part, parts};
use crate::chat::{ChatEvent, Command, ModelOption, Out};

pub struct Spec {
    pub args: &'static [&'static str],
    /// What the user runs in a terminal to log in, shown when the agent refuses to start.
    pub login: &'static str,
}

pub const GEMINI: Spec = Spec {
    args: &["gemini", "--acp"],
    login: "gemini",
};
pub const CODEX: Spec = Spec {
    args: &["codex-acp"],
    login: "codex login",
};
pub const GROK: Spec = Spec {
    args: &["grok", "agent", "stdio"],
    login: "grok login",
};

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

pub async fn run(out: Out, cwd: PathBuf, spec: Spec, mut rx: mpsc::UnboundedReceiver<Command>) {
    // Nothing is sent until the first prompt, so wait for it before spawning: a failure to
    // start then shows up as the reply to that prompt.
    let Some(first) = rx.recv().await else {
        return;
    };
    // npm installs CLIs on Windows as `.cmd` shims, which CreateProcess does not resolve
    // from a bare name; `cmd /C` does.
    let shell: &[&str] = if cfg!(windows) { &["cmd", "/C"] } else { &[] };
    let agent = match AcpAgent::from_args(shell.iter().chain(spec.args).copied()) {
        Ok(a) => a,
        Err(e) => {
            return out.emit(ChatEvent::Error {
                message: e.to_string(),
            });
        }
    };

    let on_update = out.clone();
    let session_out = out.clone();
    let result = Client
        .v1()
        .on_receive_notification(
            async move |n: SessionNotification, _cx| {
                if let SessionUpdate::AgentMessageChunk(chunk) = n.update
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
            let created = cx
                .send_request(NewSessionRequest::new(cwd))
                .block_task()
                .await?;
            let session = created.session_id;
            let mut pick = model_pick(&out, created.config_options.as_deref().unwrap_or(&[]));

            let mut next = Some(first);
            loop {
                let cmd = match next.take() {
                    Some(cmd) => cmd,
                    None => match rx.recv().await {
                        Some(cmd) => cmd,
                        None => break,
                    },
                };
                let Command::Prompt {
                    text,
                    model,
                    attachments,
                } = cmd
                else {
                    continue;
                };
                let blocks = match prompt_blocks(&text, &attachments, caps) {
                    Ok(b) => b,
                    Err(message) => {
                        out.emit(ChatEvent::Error { message });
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
                            Some(Command::Prompt { .. }) => {} // the UI only sends between turns
                            None => return Ok(()),
                        },
                    }
                };
                match done {
                    Ok(_) => out.emit(ChatEvent::Done),
                    Err(e) => out.emit(ChatEvent::Error {
                        message: e.to_string(),
                    }),
                }
            }
            Ok(())
        })
        .await;

    if let Err(e) = result {
        let name = spec.args[0];
        out.emit(ChatEvent::Error {
            message: format!(
                "o `{name}` não respondeu: {e}\n\nSe ainda não fez login, rode `{}` no terminal e envie de novo.",
                spec.login
            ),
        });
    }
}
