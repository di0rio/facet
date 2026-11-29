//! One conversation at a time: the UI sends prompts here, and the agent's reply comes back
//! to the UI as `chat` events. Each agent runs in its own task that owns the child process,
//! so dropping the session (new conversation, other agent) also kills the process.

use std::path::PathBuf;

use serde::Serialize;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, mpsc};

use crate::attach::Attachment;
use crate::{acp, claude};

/// What the UI renders. A turn is any number of `Delta`s followed by `Done` or `Error`.
/// `Model` and `Usage` can arrive at any time and only update the composer.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ChatEvent {
    Delta {
        text: String,
    },
    Done,
    Error {
        message: String,
    },
    /// The model the agent is really using. `options` is empty when the UI already knows
    /// the choices (Claude's `--model` aliases).
    Model {
        name: String,
        value: String,
        options: Vec<ModelOption>,
    },
    /// Plan usage as reported by the agent itself, never estimated.
    Usage {
        windows: Vec<UsageWindow>,
    },
}

#[derive(Clone, Serialize)]
pub struct ModelOption {
    pub value: String,
    pub name: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageWindow {
    pub name: String,
    /// 0.0 to 1.0.
    pub used: f64,
    /// Unix seconds.
    pub resets_at: Option<i64>,
}

/// Every event carries the conversation it belongs to, so the UI can drop late events
/// from a session that was already replaced.
#[derive(Clone, Serialize)]
struct Tagged {
    conv: u64,
    #[serde(flatten)]
    event: ChatEvent,
}

#[derive(Clone)]
pub struct Out {
    app: AppHandle,
    conv: u64,
}

impl Out {
    pub fn emit(&self, event: ChatEvent) {
        // Only fails if the window is gone, and then nobody is left to show it to.
        let _ = self.app.emit(
            "chat",
            Tagged {
                conv: self.conv,
                event,
            },
        );
    }
}

pub enum Command {
    /// `model` is the user's pick, or `None` for the agent's default.
    Prompt {
        text: String,
        model: Option<String>,
        attachments: Vec<Attachment>,
    },
    Cancel,
}

struct Session {
    agent: String,
    conv: u64,
    tx: mpsc::UnboundedSender<Command>,
    task: JoinHandle<()>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Default)]
pub struct Chat(Mutex<Option<Session>>);

fn start(app: &AppHandle, agent: &str, conv: u64) -> Result<Session, String> {
    // Agents run in a neutral folder, not wherever the app was launched from, so a chat
    // never picks up a random project's files or instructions.
    let cwd: PathBuf = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("chat");
    std::fs::create_dir_all(&cwd).map_err(|e| e.to_string())?;

    let (tx, rx) = mpsc::unbounded_channel();
    let out = Out {
        app: app.clone(),
        conv,
    };
    let task = match agent {
        "claude" => tauri::async_runtime::spawn(claude::run(out, cwd, rx)),
        "gemini" => tauri::async_runtime::spawn(acp::run(out, cwd, acp::GEMINI, rx)),
        "codex" => tauri::async_runtime::spawn(acp::run(out, cwd, acp::CODEX, rx)),
        "grok" => tauri::async_runtime::spawn(acp::run(out, cwd, acp::GROK, rx)),
        other => return Err(format!("agente desconhecido: {other}")),
    };
    Ok(Session {
        agent: agent.to_owned(),
        conv,
        tx,
        task,
    })
}

#[tauri::command]
pub async fn send(
    app: AppHandle,
    chat: State<'_, Chat>,
    conv: u64,
    agent: String,
    text: String,
    model: Option<String>,
    attachments: Vec<Attachment>,
) -> Result<(), String> {
    let mut session = chat.0.lock().await;
    // A finished task (the agent failed to start, say before a login) gets a fresh
    // session, so sending again after fixing the problem just works.
    let stale = session
        .as_ref()
        .is_none_or(|s| s.agent != agent || s.conv != conv || s.tx.is_closed());
    if stale {
        *session = Some(start(&app, &agent, conv)?);
    }
    let s = session.as_ref().expect("session was just set");
    s.tx.send(Command::Prompt {
        text,
        model,
        attachments,
    })
    .map_err(|_| "o agente encerrou; envie de novo".to_owned())
}

#[tauri::command]
pub async fn cancel(chat: State<'_, Chat>) -> Result<(), ()> {
    if let Some(s) = chat.0.lock().await.as_ref() {
        let _ = s.tx.send(Command::Cancel);
    }
    Ok(())
}

#[tauri::command]
pub async fn reset(chat: State<'_, Chat>) -> Result<(), ()> {
    chat.0.lock().await.take();
    Ok(())
}
