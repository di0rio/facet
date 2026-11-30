//! One conversation at a time: the UI sends prompts here, and the agent's reply comes back
//! to the UI as `chat` events. Each agent runs in its own task that owns the child process,
//! so dropping the session (new conversation, other agent) also kills the process.

use std::path::PathBuf;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, mpsc};

use crate::accounts::{self, Accounts};
use crate::attach::Attachment;
use crate::claude::Extras;
use crate::code::{self, CodeStart, Permissions, Prompt};
use crate::rtk::Rtk;
use crate::setup::{self, Setups};
use crate::store::{self, Store, TurnUsage};
use crate::{acp, claude, skills, snapshot};

/// What the UI renders. A turn is any number of `Delta`s followed by `Done` or `Error`.
/// `Model`, `Usage` and `Notice` can arrive at any time; the first two only update the composer.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ChatEvent {
    Delta {
        text: String,
    },
    /// `usage` is what the agent reported for the turn; `None` when it reported nothing.
    Done {
        usage: Option<TurnUsage>,
    },
    /// `auth` tells the UI to offer the login card next to the message (`kind` is already
    /// taken by the event tag).
    Error {
        message: String,
        auth: bool,
    },
    /// The model the agent is really using. `options` is empty when the UI already knows
    /// the choices (Claude's `--model` aliases).
    Model {
        name: String,
        value: String,
        options: Vec<ModelOption>,
    },
    /// The reasoning effort the agent is really using and the levels it offers. Claude's are
    /// fixed in the UI, so only ACP agents send this.
    Effort {
        value: String,
        options: Vec<ModelOption>,
    },
    /// Plan usage as reported by the agent itself, never estimated.
    Usage {
        windows: Vec<UsageWindow>,
    },
    /// A muted line in the thread. Not part of the history.
    Notice {
        text: String,
    },
    /// Código mode: a tool the agent ran. The first event for an `id` carries the title and
    /// the category; later ones only what changed (`status`: `running`, `done`, `failed`).
    Tool {
        id: String,
        title: Option<String>,
        tool: Option<String>,
        status: Option<String>,
        output: Option<String>,
    },
    /// Código mode: the setup script of a new worktree. `text` is output, `status` is
    /// `running`, `done` or `failed`. Never saved and never sent to the agent.
    Setup {
        text: Option<String>,
        status: Option<String>,
    },
    /// Código mode: the agent waits for the user's answer (`permission_answer`).
    Permission {
        id: String,
        #[serde(flatten)]
        prompt: Prompt,
    },
}

impl ChatEvent {
    /// `auth` is guessed from the text, for agents that only report failures as prose.
    pub fn error(message: impl Into<String>) -> Self {
        let message = message.into();
        let low = message.to_lowercase();
        let auth = ["auth", "login", "log in", "401", "403"]
            .iter()
            .any(|k| low.contains(k));
        Self::Error { message, auth }
    }

    pub fn auth_error(message: impl Into<String>) -> Self {
        Self::Error {
            message: message.into(),
            auth: true,
        }
    }
}

#[derive(Clone, Serialize)]
pub struct ModelOption {
    pub value: String,
    pub name: String,
}

#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UsageWindow {
    pub name: String,
    /// 0.0 to 1.0.
    pub used: f64,
    /// Unix seconds.
    pub resets_at: Option<i64>,
    /// The reset as the CLI printed it, when it gave no timestamp ("Nov 29, 4:20pm").
    pub resets_text: Option<String>,
}

/// Every event carries the conversation it belongs to, so the UI can drop late events
/// from a session that was already replaced.
#[derive(Clone, Serialize)]
struct Tagged {
    conv: u64,
    #[serde(flatten)]
    event: ChatEvent,
}

/// For events that do not come from an agent session (the worktree's setup script).
pub fn emit(app: &AppHandle, conv: u64, event: ChatEvent) {
    // Only fails if the window is gone, and then nobody is left to show it to.
    let _ = app.emit("chat", Tagged { conv, event });
}

/// Besides forwarding events to the UI, `Out` is where the history is written: the reply is
/// collected from the deltas and saved when the turn ends, so nothing depends on the UI.
#[derive(Clone)]
pub struct Out {
    app: AppHandle,
    conv: u64,
    /// The conversation's row in the history.
    db: String,
    reply: Arc<StdMutex<String>>,
}

impl Out {
    pub fn emit(&self, event: ChatEvent) {
        match &event {
            ChatEvent::Delta { text } => self.reply.lock().expect("reply lock").push_str(text),
            ChatEvent::Done { usage } => self.save_reply(None, *usage),
            ChatEvent::Error { message, .. } => self.save_reply(Some(message), None),
            _ => {}
        }
        // Only fails if the window is gone, and then nobody is left to show it to.
        let _ = self.app.emit(
            "chat",
            Tagged {
                conv: self.conv,
                event,
            },
        );
    }

    /// Asks the user and waits, with no timeout: the agent is paused until there is an answer.
    /// `None` is a refusal that nobody chose (stop, or the conversation was left).
    pub async fn ask(&self, prompt: Prompt) -> Option<String> {
        let (id, answer) = self.app.state::<Permissions>().register();
        self.emit(ChatEvent::Permission { id, prompt });
        answer.await.ok().flatten()
    }

    /// The agent's own id for this conversation, kept so it can be resumed later.
    pub fn session(&self, id: &str) {
        let store = self.app.state::<Store>();
        log_err(store.set_agent_session(&self.db, id));
    }

    /// Saves what the agent said so far (a cancelled turn keeps its partial text), then the
    /// error if there is one.
    fn save_reply(&self, error: Option<&str>, usage: Option<TurnUsage>) {
        let text = std::mem::take(&mut *self.reply.lock().expect("reply lock"));
        let store = self.app.state::<Store>();
        if !text.trim().is_empty() {
            log_err(store.add_message(&self.db, "agent", &text, usage));
        }
        if let Some(message) = error {
            log_err(store.add_message(&self.db, "error", message, None));
        }
        store::changed(&self.app);
    }
}

/// Tool output shown under a tool row: a build log would otherwise flood the webview.
pub fn clip(text: &str) -> String {
    const MAX: usize = 4000;
    match text.char_indices().nth(MAX) {
        Some((i, _)) => format!("{}…", &text[..i]),
        None => text.to_owned(),
    }
}

/// A history write that fails must not break the chat; the reply is on screen either way.
fn log_err<T>(r: rusqlite::Result<T>) {
    if let Err(e) = r {
        eprintln!("facet: history write failed: {e}");
    }
}

pub enum Command {
    /// `model` is the user's pick, or `None` for the agent's default.
    Prompt {
        text: String,
        model: Option<String>,
        /// Claude's `--autocompact` value; `None` leaves the CLI's own default.
        autocompact: Option<String>,
        /// Reasoning effort: Claude's `--effort` value, or an ACP effort option's; `None`
        /// leaves the agent's own default.
        effort: Option<String>,
        /// The "Respostas curtas" switch: the agent is told to answer tersely.
        terse: bool,
        /// The "Comprimir saída de comandos" switch (Código mode, when rtk is bundled).
        rtk: bool,
        /// "Código enxuto" and the MCP servers ticked for it; read once, on the first prompt.
        lean: bool,
        mcps: Vec<String>,
        attachments: Vec<Attachment>,
    },
    Cancel,
    /// The conversation is being left: ACP agents release their session, then the process
    /// is killed. Claude has nothing to release.
    Close,
}

struct Session {
    agent: String,
    conv: u64,
    tx: mpsc::UnboundedSender<Command>,
    task: JoinHandle<()>,
    out: Out,
}

impl Session {
    /// Gives an ACP agent a moment to close its session before the process tree is killed
    /// (on drop), so the next `session/load` finds it free.
    async fn shutdown(mut self) {
        if self.agent != "claude" && self.tx.send(Command::Close).is_ok() {
            let _ = tokio::time::timeout(Duration::from_millis(2500), &mut self.task).await;
        }
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.task.abort();
        // Questions of a session that is gone have nobody left to answer them.
        self.out.app.state::<Permissions>().clear();
        // A reply cut off by a new conversation keeps what was already written.
        self.out.save_reply(None, None);
    }
}

/// The session lives only while a conversation is being used; `history` outlives it, so
/// an opened conversation knows its row before anything is sent.
#[derive(Default)]
struct Inner {
    session: Option<Session>,
    /// The open conversation's row in the history; `None` until its first message.
    history: Option<String>,
    /// Set by `conv_truncate`: the next fresh session gets the surviving messages as context.
    seed: bool,
}

#[derive(Default)]
pub struct Chat(Mutex<Inner>);

impl Chat {
    /// For app exit: the agents' processes must not outlive the window.
    pub async fn shutdown(&self) {
        let session = self.0.lock().await.session.take();
        if let Some(s) = session {
            s.shutdown().await;
        }
    }
}

fn start(app: &AppHandle, agent: &str, conv: u64, db: &str) -> Result<Session, String> {
    // Chat runs in a neutral folder, not wherever the app was launched from, so it never picks
    // up a random project's files or instructions. Código runs in the project (or its worktree).
    let code = app.state::<Store>().code_of(db);
    let cwd: PathBuf = if let Some(c) = &code {
        let dir = PathBuf::from(c.worktree.as_deref().unwrap_or(&c.project));
        if !dir.is_dir() {
            return Err(format!("a pasta {} não existe mais", dir.display()));
        }
        dir
    } else {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("chat");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        dir
    };
    let code = code.is_some();

    // A conversation opened from the history picks up the agent's own session again, in the
    // account's home it was started in.
    let resume = app.state::<Store>().agent_session(db);
    let home = app
        .state::<Store>()
        .account_of(db)
        .and_then(|id| app.state::<Accounts>().dir(agent, Some(&id)));
    // rtk only wraps shell commands, which only Código mode runs. Only Claude can take its
    // hook without touching the user's own config.
    let rtk = if code && agent == "claude" {
        Rtk::locate(app)
    } else {
        None
    };
    let lean_dir = app
        .path()
        .app_data_dir()
        .ok()
        .map(|d| d.join("lean").join(db));
    let (tx, rx) = mpsc::unbounded_channel();
    let out = Out {
        app: app.clone(),
        conv,
        db: db.to_owned(),
        reply: Arc::default(),
    };
    let task = match agent {
        "claude" => tauri::async_runtime::spawn(claude::run(
            out.clone(),
            cwd,
            home,
            resume,
            code,
            Extras { rtk, lean_dir },
            rx,
        )),
        "gemini" => tauri::async_runtime::spawn(acp::run(
            out.clone(),
            cwd,
            home,
            acp::GEMINI,
            resume,
            code,
            rx,
        )),
        "codex" => tauri::async_runtime::spawn(acp::run(
            out.clone(),
            cwd,
            home,
            acp::CODEX,
            resume,
            code,
            rx,
        )),
        "grok" => tauri::async_runtime::spawn(acp::run(
            out.clone(),
            cwd,
            home,
            acp::GROK,
            resume,
            code,
            rx,
        )),
        other => return Err(format!("agente desconhecido: {other}")),
    };
    Ok(Session {
        agent: agent.to_owned(),
        conv,
        tx,
        task,
        out,
    })
}

/// Per-turn extras, grouped to stay under clippy's argument limit.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendOpts {
    autocompact: Option<String>,
    effort: Option<String>,
    #[serde(default = "yes")]
    terse: bool,
    #[serde(default = "yes")]
    rtk: bool,
    #[serde(default = "yes")]
    lean: bool,
    #[serde(default)]
    mcps: Vec<String>,
    /// The account the composer shows for this agent; `None` is the active one.
    account: Option<String>,
    #[serde(default)]
    attachments: Vec<Attachment>,
    /// Skills (`/name`) the user attached to this message.
    #[serde(default)]
    skills: Vec<String>,
    code: Option<CodeStart>,
}

fn yes() -> bool {
    true
}

#[tauri::command]
pub async fn send(
    app: AppHandle,
    conv: u64,
    agent: String,
    text: String,
    model: Option<String>,
    opts: SendOpts,
) -> Result<String, String> {
    // Checked before a history row is created for it.
    if !["claude", "gemini", "codex", "grok"].contains(&agent.as_str()) {
        return Err(format!("agente desconhecido: {agent}"));
    }
    // Fetched here instead of as parameters to stay under clippy's argument limit.
    let store = app.state::<Store>();
    let chat = app.state::<Chat>();
    let mut chat = chat.0.lock().await;
    // Set when this message creates a worktree that has a setup script to run.
    let mut setup_run = None;
    let db = match chat.history.clone() {
        Some(id) => id,
        None => {
            // The worktree is made first: if it fails there is no half-created conversation.
            let setup = match opts.code {
                Some(c) => {
                    let project = c.project.clone();
                    let made = code::prepare(c).await?;
                    if let Some(dir) = &made.worktree
                        && let Some(script) = app.state::<Setups>().script_for(&project)
                    {
                        setup_run = Some((PathBuf::from(dir), script));
                    }
                    Some(made)
                }
                None => None,
            };
            let id = store
                .create_conv(&agent, model.as_deref(), &store::make_title(&text))
                .map_err(|e| e.to_string())?;
            if let Some(s) = setup {
                store
                    .set_code(&id, &s.project, s.worktree.as_deref(), s.branch.as_deref())
                    .map_err(|e| e.to_string())?;
            }
            chat.history = Some(id.clone());
            id
        }
    };
    // The account is stored as `None` for the principal. A conversation moved to another one
    // (a limit was hit) loses its session, which lives in the old account's home: the new
    // session is caught up from the history, as after a rewind.
    let accounts = app.state::<Accounts>();
    let want = opts
        .account
        .clone()
        .unwrap_or_else(|| accounts.active(&agent));
    let want = (want != accounts::MAIN).then_some(want);
    if store.account_of(&db) != want {
        if let Some(old) = chat.session.take() {
            old.shutdown().await;
        }
        store
            .set_account(&db, want.as_deref())
            .map_err(|e| e.to_string())?;
        chat.seed = new_conv_seed(&store, &db);
    }
    // A skill's text goes to the agent once per conversation: after that it is in its context.
    // Read before saving, so an uninstalled skill fails the send instead of being half-done.
    let used = store.skills_used(&db);
    let mut injected = Vec::new();
    for name in &opts.skills {
        if !used.contains(name) && !injected.iter().any(|(n, _)| n == name) {
            injected.push((name.clone(), skills::skill_get(name)?));
        }
    }
    // The user's message is saved before anything can go wrong with the agent.
    let meta: Vec<store::AttachmentMeta> = opts.attachments.iter().map(|a| a.meta()).collect();
    let message = store
        .set_model(&db, model.as_deref())
        .and_then(|()| store.add_user_message(&db, &text, &meta, &opts.skills))
        .map_err(|e| e.to_string())?;
    store::changed(&app);
    // Código mode: the files as they are before this turn, for "Voltar até aqui". Outside a git
    // repository there is nothing to save and the turn simply goes on.
    if let Some(c) = store.code_of(&db) {
        let dir = PathBuf::from(c.worktree.as_deref().unwrap_or(&c.project));
        if let Ok(Ok(sha)) = tokio::task::spawn_blocking(move || snapshot::take(&dir)).await {
            log_err(store.set_snapshot(message, &sha));
        }
    }

    // A finished task (the agent failed to start, say before a login) gets a fresh
    // session, so sending again after fixing the problem just works.
    let stale = chat
        .session
        .as_ref()
        .is_none_or(|s| s.agent != agent || s.conv != conv || s.tx.is_closed());
    let mut prompt = text;
    if stale {
        if let Some(old) = chat.session.take() {
            old.shutdown().await;
        }
        if std::mem::take(&mut chat.seed) {
            prompt = seeded(&store, &db, prompt);
        }
        chat.session = Some(start(&app, &agent, conv, &db)?);
    }
    let prompt = skills::with_skills(&injected, &prompt);
    let s = chat.session.as_ref().expect("session was just set");
    s.tx.send(Command::Prompt {
        text: prompt,
        model,
        autocompact: opts.autocompact,
        effort: opts.effort,
        terse: opts.terse,
        rtk: opts.rtk,
        lean: opts.lean,
        mcps: opts.mcps,
        attachments: opts.attachments,
    })
    .map_err(|_| "o agente encerrou; envie de novo".to_owned())?;
    if let Some((dir, script)) = setup_run {
        setup::run(app.clone(), conv, dir, script);
    }
    // The UI learns the conversation's id here, since it is created on the first message.
    Ok(db)
}

#[tauri::command]
pub async fn cancel(chat: State<'_, Chat>, perms: State<'_, Permissions>) -> Result<(), ()> {
    // A stop answers every open question with "cancelled", or the agent would wait for them.
    perms.clear();
    if let Some(s) = chat.0.lock().await.session.as_ref() {
        let _ = s.tx.send(Command::Cancel);
    }
    Ok(())
}

#[tauri::command]
pub async fn reset(chat: State<'_, Chat>) -> Result<(), ()> {
    let mut chat = chat.0.lock().await;
    if let Some(old) = chat.session.take() {
        old.shutdown().await;
    }
    chat.history = None;
    chat.seed = false;
    Ok(())
}

impl Chat {
    /// Ends the live session if it belongs to conversation `id`.
    pub async fn leave(&self, id: &str) {
        let mut inner = self.0.lock().await;
        if inner.history.as_deref() == Some(id)
            && let Some(old) = inner.session.take()
        {
            old.shutdown().await;
        }
    }
}

/// Opens a conversation from the history: the live session goes away, and the next `send`
/// starts the agent again with the stored session id (see `start`).
#[tauri::command]
pub async fn conv_open(
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    id: String,
) -> Result<(), String> {
    store
        .agent_of(&id)
        .ok_or_else(|| "conversa não encontrada".to_owned())?;
    let mut chat = chat.0.lock().await;
    if let Some(old) = chat.session.take() {
        old.shutdown().await;
    }
    chat.history = Some(id);
    chat.seed = false;
    Ok(())
}

/// Regenerate and edit redo a turn, but neither `claude --resume` nor ACP `session/load` can
/// rewind a session to the middle (claude 2.1 has `--fork-session`, which copies the whole
/// thing, and no resume-at option). So the truncated conversation starts a fresh agent session
/// and the surviving messages go in as a transcript with the first prompt. Tool state and
/// reasoning from the older turns are lost; the visible dialogue is kept.
/// A conversation that already has messages needs its history replayed to a fresh session.
fn new_conv_seed(store: &Store, db: &str) -> bool {
    store
        .get(db)
        .ok()
        .flatten()
        .is_some_and(|d| d.messages.iter().any(|m| m.role != "error"))
}

fn seeded(store: &Store, db: &str, text: String) -> String {
    let Ok(Some(detail)) = store.get(db) else {
        return text;
    };
    // The last row is the message being sent, which is already saved.
    let n = detail.messages.len().saturating_sub(1);
    let prior: Vec<_> = detail.messages[..n]
        .iter()
        .filter(|m| m.role != "error")
        .map(|m| (m.role == "user", m.content.as_str()))
        .collect();
    with_transcript(&prior, text)
}

fn with_transcript(prior: &[(bool, &str)], text: String) -> String {
    if prior.is_empty() {
        return text;
    }
    let mut out = String::from(
        "Esta conversa continua de um ponto anterior. Transcrição até aqui (use como contexto,          não responda a ela):

",
    );
    for (user, content) in prior {
        out.push_str(if *user { "Usuário: " } else { "Assistente: " });
        out.push_str(content);
        out.push_str(
            "

",
        );
    }
    out.push_str(
        "---
Mensagem atual do usuário:
",
    );
    out.push_str(&text);
    out
}

/// Deletes the message `from` and all after it so the UI can send the turn again. A live
/// session is closed: see `seeded` for how the agent catches up.
#[tauri::command]
pub async fn conv_truncate(
    app: AppHandle,
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    id: String,
    from: i64,
) -> Result<(), String> {
    let mut chat = chat.0.lock().await;
    if let Some(old) = chat.session.take() {
        old.shutdown().await;
    }
    store.truncate(&id, from).map_err(|e| e.to_string())?;
    chat.seed = true;
    store::changed(&app);
    Ok(())
}

#[derive(Serialize)]
pub struct Rewound {
    /// Whether the project's files were put back too.
    files: bool,
}

/// "Voltar até aqui": the message `from` and everything after it go, and in Código mode the
/// files return to how they were before it. The agent's session is dropped and nothing is
/// replayed (unlike regenerate): the next turn starts with a fresh context, so a rewind never
/// adds tokens by itself.
#[tauri::command]
pub async fn conv_rewind(
    app: AppHandle,
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    id: String,
    from: i64,
) -> Result<Rewound, String> {
    let mut chat = chat.0.lock().await;
    if let Some(old) = chat.session.take() {
        old.shutdown().await;
    }
    let mut files = false;
    if let (Some(sha), Some(c)) = (store.snapshot_of(&id, from), store.code_of(&id)) {
        let dir = PathBuf::from(c.worktree.as_deref().unwrap_or(&c.project));
        tokio::task::spawn_blocking(move || snapshot::restore(&dir, &sha))
            .await
            .map_err(|e| e.to_string())??;
        files = true;
    }
    store.truncate(&id, from).map_err(|e| e.to_string())?;
    chat.seed = false;
    store::changed(&app);
    Ok(Rewound { files })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcript_prefixes_only_when_there_is_history() {
        assert_eq!(with_transcript(&[], "oi".into()), "oi");
        let t = with_transcript(&[(true, "a"), (false, "b")], "c".into());
        assert!(t.contains(
            "Usuário: a

Assistente: b

"
        ));
        assert!(t.ends_with(
            "Mensagem atual do usuário:
c"
        ));
    }
}
