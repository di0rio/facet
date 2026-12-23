//! Conversations can run side by side: the UI sends prompts here, and each agent's reply comes
//! back to the UI as `chat` events tagged with its conversation. Each agent runs in its own task
//! that owns the child process, so dropping a session also kills the process.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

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
    /// The agent's reasoning as it streams (a summary for Claude). Shown, never saved.
    Thinking {
        text: String,
    },
    /// How full the context window is, in tokens, as the agent reports it.
    Context {
        used: u64,
        size: u64,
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
        /// The account whose limits these are (`main` for the principal), filled in by `Out`:
        /// a conversation on another account must not move the bar of the one picked.
        account: Option<String>,
    },
    /// The chat sat idle past the cache's life and restarted from its text instead of
    /// resending `used` tokens of context. The UI words the line in its language.
    Lightened {
        used: u64,
    },
    /// Claude summarized the idle chat while its cache was still warm (`idle_compact`), so
    /// coming back rewrites the summary instead of `used` tokens of context.
    Compacted {
        used: u64,
    },
    /// A muted line in the thread. Not part of the history.
    Notice {
        text: String,
    },
    /// Claude only: Remote Control changed by itself, after its process was restarted (a new
    /// link) or lost (`url` is `None`, with the reason in `error` when there is one).
    Remote {
        url: Option<String>,
        error: Option<String>,
    },
    /// Claude only: a turn sent from claude.ai or the Claude app over Remote Control starts.
    /// `text` is what the user typed there; it is saved like a message sent here.
    Remoteturn {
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
        /// A picture the tool gave the agent (an image file it read), as a `data:` URL, so the
        /// user sees what the agent saw (see `image_url`).
        image: Option<String>,
        /// Lines `[added, removed]` by an edit, for the "+3 −1" beside it. Claude only: ACP tool
        /// calls don't carry the edit.
        lines: Option<[usize; 2]>,
    },
    /// Código mode: a subagent Claude started. The first event for an `id` has the title, the
    /// `role` (subagent type) and `background`; progress events bring `activity` (what it does
    /// now), `tokens`, `tools` and `ms` so far; the last one a `status` other than `running`.
    Agent {
        id: String,
        title: Option<String>,
        role: Option<String>,
        background: Option<bool>,
        activity: Option<String>,
        tokens: Option<u64>,
        tools: Option<u64>,
        ms: Option<u64>,
        status: Option<String>,
    },
    /// The agent's own task list, whole each time (ACP `plan`). Shown while the turn runs, never
    /// saved. Claude has none: its task tool would add to every request.
    Plan {
        steps: Vec<PlanStep>,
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
        prompt: Box<Prompt>,
    },
}

impl ChatEvent {
    /// `auth` is guessed from the text, for agents that only report failures as prose.
    pub fn error(message: impl Into<String>) -> Self {
        let message = message.into();
        let auth = Self::looks_like_auth(&message);
        Self::Error { message, auth }
    }

    pub fn looks_like_auth(text: &str) -> bool {
        let low = text.to_lowercase();
        ["auth", "login", "log in", "401", "403"]
            .iter()
            .any(|k| low.contains(k))
    }

    pub fn auth_error(message: impl Into<String>) -> Self {
        Self::Error {
            message: message.into(),
            auth: true,
        }
    }
}

#[derive(Clone, Serialize, Debug, PartialEq)]
pub struct PlanStep {
    pub text: String,
    /// `pending`, `running` or `done`.
    pub status: &'static str,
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

/// Every event carries the conversation it belongs to: `conv` is the UI's own counter for the
/// view (late events from a replaced one are dropped), `id` the conversation's row in the
/// history, which is how a conversation running in the background is recognised.
#[derive(Clone, Serialize)]
struct Tagged {
    conv: u64,
    id: String,
    #[serde(flatten)]
    event: ChatEvent,
}

/// For events that do not come from an agent session (the worktree's setup script).
pub fn emit(app: &AppHandle, conv: u64, id: &str, event: ChatEvent) {
    // Only fails if the window is gone, and then nobody is left to show it to.
    let _ = app.emit(
        "chat",
        Tagged {
            conv,
            id: id.to_owned(),
            event,
        },
    );
}

/// Besides forwarding events to the UI, `Out` is where the history is written: the reply is
/// collected from the deltas and saved when the turn ends, so nothing depends on the UI.
#[derive(Clone)]
pub struct Out {
    app: AppHandle,
    /// The UI's counter for the view showing this conversation. It changes when the user comes
    /// back to a conversation that kept running in the background.
    conv: Arc<AtomicU64>,
    /// A turn is in progress: the session is not idle, so it must not be evicted.
    busy: Arc<AtomicBool>,
    /// The claude.ai link while Remote Control is on. claude.ai can send turns at any time, so
    /// the session is never evicted then.
    remote: Arc<StdMutex<Option<String>>>,
    /// The conversation's row in the history.
    db: String,
    reply: Arc<StdMutex<String>>,
    /// Saved with the reply, then cleared for the next turn (see `Store::add_reply`).
    uuid: Arc<StdMutex<Option<String>>>,
    /// The context size and the 5h window's use the agent last reported, for `idle_compact`.
    context: Arc<AtomicU64>,
    window_5h: Arc<StdMutex<Option<f64>>>,
}

impl Out {
    pub fn emit(&self, event: ChatEvent) {
        let event = match event {
            ChatEvent::Usage { windows, .. } => ChatEvent::Usage {
                windows,
                account: Some(
                    self.app
                        .state::<Store>()
                        .account_of(&self.db)
                        .unwrap_or_else(|| accounts::MAIN.to_owned()),
                ),
            },
            e => e,
        };
        match &event {
            ChatEvent::Delta { text } => self.reply.lock().expect("reply lock").push_str(text),
            // Kept with its time, so a send after the cache expired can restart from the text.
            ChatEvent::Context { used, .. } => {
                self.context.store(*used, Ordering::Relaxed);
                log_err(self.app.state::<Store>().set_context(&self.db, *used));
            }
            ChatEvent::Usage { windows, .. } => {
                if let Some(w) = windows.iter().find(|w| w.name == "5h") {
                    *self.window_5h.lock().expect("window lock") = Some(w.used);
                }
            }
            ChatEvent::Done { usage } => {
                self.busy.store(false, Ordering::Relaxed);
                self.save_reply(None, *usage);
            }
            ChatEvent::Error { message, .. } => {
                self.busy.store(false, Ordering::Relaxed);
                self.save_reply(Some(message), None);
            }
            ChatEvent::Remoteturn { text } => {
                self.busy.store(true, Ordering::Relaxed);
                let store = self.app.state::<Store>();
                log_err(store.add_user_message(&self.db, text, &[], &[]));
                store::changed(&self.app);
            }
            ChatEvent::Remote { url, .. } => self.set_remote(url.clone()),
            _ => {}
        }
        // Only fails if the window is gone, and then nobody is left to show it to.
        emit(
            &self.app,
            self.conv.load(Ordering::Relaxed),
            &self.db,
            event,
        );
    }

    /// Asks the user and waits, with no timeout: the agent is paused until there is an answer.
    /// `None` is a refusal that nobody chose (stop, or the conversation was left).
    pub async fn ask(&self, prompt: Prompt) -> Option<String> {
        let perms = self.app.state::<Permissions>();
        let (id, answer) = perms.register(&self.db);
        perms.set_prompt(&id, prompt.clone());
        self.emit(ChatEvent::Permission {
            id,
            prompt: Box::new(prompt),
        });
        answer.await.ok().flatten()
    }

    pub fn set_remote(&self, url: Option<String>) {
        *self.remote.lock().expect("remote lock") = url;
    }

    pub fn remote(&self) -> Option<String> {
        self.remote.lock().expect("remote lock").clone()
    }

    /// The agent's own id for this conversation, kept so it can be resumed later.
    pub fn session(&self, id: &str) {
        let store = self.app.state::<Store>();
        log_err(store.set_agent_session(&self.db, id));
    }

    /// Claude's id for the reply's latest message with text (see `Store::add_reply`).
    pub fn reached(&self, uuid: &str) {
        *self.uuid.lock().expect("uuid lock") = Some(uuid.to_owned());
    }

    /// The reply a cut conversation's session resumes at (see `Store::truncate`).
    pub fn resume_point(&self) -> Option<String> {
        self.app.state::<Store>().resume_at(&self.db)
    }

    pub fn resumed(&self) {
        log_err(self.app.state::<Store>().clear_resume_at(&self.db));
    }

    /// The context the agent last reported, in tokens.
    pub fn context_used(&self) -> u64 {
        self.context.load(Ordering::Relaxed)
    }

    /// The 5h window is almost used up: a summary nobody asked for could be what hits the limit.
    pub fn near_limit(&self) -> bool {
        self.window_5h
            .lock()
            .expect("window lock")
            .is_some_and(|u| u >= 0.9)
    }

    /// The session was summarized down to `post` tokens. Kept as the context size, so a send
    /// after the cache expired resumes the summary instead of restarting from the chat's text
    /// (see `Store::cold_context`).
    pub fn compacted(&self, post: u64) {
        self.context.store(post, Ordering::Relaxed);
        log_err(self.app.state::<Store>().set_context(&self.db, post));
        self.skills_gone();
    }

    /// The session was summarized, which keeps what a skill said at best loosely: an ask after
    /// it sends the skill's text again.
    pub fn skills_gone(&self) {
        log_err(self.app.state::<Store>().forget_skills(&self.db));
    }

    /// The resume point is not in the agent's session (compacted away, or from an older one):
    /// the session is dropped and `text` goes to a fresh one with the chat's text, as after a
    /// cut that could not resume.
    pub fn restart_from_text(&self, text: String) -> String {
        let store = self.app.state::<Store>();
        log_err(
            store
                .clear_agent_session(&self.db)
                .and_then(|()| store.set_seed(&self.db, true)),
        );
        seeded(&store, &self.db, text)
    }

    /// Saves what the agent said so far (a cancelled turn keeps its partial text), then the
    /// error if there is one.
    fn save_reply(&self, error: Option<&str>, usage: Option<TurnUsage>) {
        let text = std::mem::take(&mut *self.reply.lock().expect("reply lock"));
        let uuid = self.uuid.lock().expect("uuid lock").take();
        let store = self.app.state::<Store>();
        if !text.trim().is_empty() {
            log_err(store.add_reply(&self.db, &text, usage, uuid.as_deref()));
        }
        if let Some(message) = error {
            log_err(store.add_message(&self.db, "error", message, None));
        }
        store::changed(&self.app);
    }
}

/// A tool result's picture as a `data:` URL for the row's preview. It is the image the agent
/// itself got back, so Facet reads no file. Only plain raster types, valid base64, and not
/// past a size that would bog down the event (Claude's own image limit is about 5 MB).
pub fn image_url(mime: &str, base64: &str) -> Option<String> {
    const MAX: usize = 8 * 1024 * 1024;
    let raster = ["image/png", "image/jpeg", "image/gif", "image/webp"].contains(&mime);
    let clean = base64
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b));
    (raster && clean && !base64.is_empty() && base64.len() <= MAX)
        .then(|| format!("data:{mime};base64,{base64}"))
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

/// The user's picks that a process is started with. Claude fixes them per process (a change
/// restarts it); ACP agents read the model and effort per prompt.
#[derive(Clone, Default)]
pub struct Setup {
    /// The user's pick, or `None` for the agent's default.
    pub model: Option<String>,
    /// Claude's `--autocompact` value; `None` leaves the CLI's own default.
    pub autocompact: Option<String>,
    /// Reasoning effort: Claude's `--effort` value, or an ACP effort option's; `None`
    /// leaves the agent's own default.
    pub effort: Option<String>,
    /// The "Respostas curtas" switch: the agent is told to answer tersely.
    pub terse: bool,
    /// The "Comprimir saída de comandos" switch (Código mode, when rtk is bundled).
    pub rtk: bool,
    /// "Código enxuto" and the MCP servers ticked for it; read once, on the first prompt.
    pub lean: bool,
    pub mcps: Vec<String>,
    /// The "Subagentes" switch off (Código enxuto): no `Task` tool and no `--agents`.
    pub no_subagents: bool,
    /// Código mode: Claude's `--permission-mode`; `None` asks before every action that needs it.
    pub permission: Option<&'static str>,
    /// "Web e instruções no Chat": see `claude::chat_args`.
    pub web: bool,
}

impl Setup {
    fn new(model: Option<String>, opts: &SendOpts) -> Self {
        Self {
            model,
            autocompact: opts.autocompact.clone(),
            effort: opts.effort.clone(),
            terse: opts.terse,
            rtk: opts.rtk,
            lean: opts.lean,
            mcps: opts.mcps.clone(),
            no_subagents: opts.no_subagents,
            permission: claude::permission_mode(&opts.permission),
            web: opts.web,
        }
    }
}

pub enum Command {
    Prompt {
        text: String,
        setup: Setup,
        attachments: Vec<Attachment>,
        /// "Resumir conversa parada": Claude summarizes a big idle chat before its cache expires.
        idle_compact: bool,
    },
    /// Claude only: summarize the session now (`/compact`), answering with the context size
    /// it was summarized to.
    Compact(tokio::sync::oneshot::Sender<Result<u64, String>>),
    /// Claude only: turn Remote Control on or off, answering with the session's link. `name`
    /// is how claude.ai lists the session. `setup` starts a process the way the next prompt
    /// would, so that prompt does not restart it (and change the link).
    Remote {
        on: bool,
        name: String,
        setup: Box<Setup>,
        done: tokio::sync::oneshot::Sender<Result<Option<String>, String>>,
    },
    Cancel,
    /// The conversation is being left: ACP agents release their session, then the process
    /// is killed. Claude has nothing to release.
    Close,
}

struct Session {
    agent: String,
    tx: mpsc::UnboundedSender<Command>,
    task: JoinHandle<()>,
    out: Out,
    last_used: Instant,
}

impl Session {
    /// Gives an ACP agent a moment to close its session before the process tree is killed
    /// (on drop), so the next `session/load` finds it free.
    async fn shutdown(mut self) {
        if self.agent != "claude" && self.tx.send(Command::Close).is_ok() {
            let _ = tokio::time::timeout(Duration::from_millis(2500), &mut self.task).await;
        }
        // A killed process leaves its claude.ai session open, taking messages nobody reads.
        if self.out.remote().is_some() {
            let (done, answer) = tokio::sync::oneshot::channel();
            let off = Command::Remote {
                on: false,
                name: String::new(),
                setup: Box::default(),
                done,
            };
            if self.tx.send(off).is_ok() {
                let _ = tokio::time::timeout(Duration::from_millis(2500), answer).await;
            }
            self.out.emit(ChatEvent::Remote {
                url: None,
                error: None,
            });
        }
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.task.abort();
        // Questions of a session that is gone have nobody left to answer them.
        self.out.app.state::<Permissions>().clear_for(&self.out.db);
        // A reply cut off by a new conversation keeps what was already written.
        self.out.save_reply(None, None);
    }
}

/// How many agent processes may be alive at once. Idle ones beyond it are closed, least
/// recently used first; they come back through the usual resume when their conversation is
/// used again. A running turn is never cut short for this.
const MAX_LIVE: usize = 4;

/// Sessions by conversation (its row in the history). A session lives only while its
/// conversation is in use. Which conversation a view shows is the view's business: with split
/// panes several are on screen, so every command names its conversation.
#[derive(Default)]
struct Inner {
    sessions: HashMap<String, Session>,
}

#[derive(Default)]
pub struct Chat(Mutex<Inner>);

impl Chat {
    /// For app exit: the agents' processes must not outlive the window.
    pub async fn shutdown(&self) {
        let sessions: Vec<Session> = self
            .0
            .lock()
            .await
            .sessions
            .drain()
            .map(|(_, s)| s)
            .collect();
        for s in sessions {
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
            return Err(format!("the folder {} no longer exists", dir.display()));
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
    // rtk only wraps shell commands, which only Código mode runs. Claude takes it as a hook for
    // this process; Codex by instruction (see `acp::run`). Neither touches the user's config.
    let rtk = if code && matches!(agent, "claude" | "codex") {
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
        conv: Arc::new(AtomicU64::new(conv)),
        busy: Arc::default(),
        remote: Arc::default(),
        db: db.to_owned(),
        reply: Arc::default(),
        uuid: Arc::default(),
        context: Arc::default(),
        window_5h: Arc::default(),
    };
    let task = match agent {
        "claude" => tauri::async_runtime::spawn(claude::run(
            out.clone(),
            cwd,
            home,
            resume,
            code,
            Extras {
                rtk,
                lean_dir,
                role: app.state::<Store>().role_of(db),
            },
            rx,
        )),
        other => match acp::spec(other) {
            Some(spec) => tauri::async_runtime::spawn(acp::run(
                out.clone(),
                cwd,
                home,
                spec,
                resume,
                acp::Code { on: code, rtk },
                rx,
            )),
            None => return Err(format!("unknown agent: {other}")),
        },
    };
    Ok(Session {
        agent: agent.to_owned(),
        tx,
        task,
        out,
        last_used: Instant::now(),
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
    #[serde(default)]
    no_subagents: bool,
    /// The account the composer shows for this agent; `None` is the active one.
    account: Option<String>,
    #[serde(default)]
    attachments: Vec<Attachment>,
    /// Skills (`/name`) the user attached to this message.
    #[serde(default)]
    skills: Vec<String>,
    code: Option<CodeStart>,
    /// `auto`, `edits`, `plan` or `ask`: see `claude::permission_mode`.
    #[serde(default)]
    permission: String,
    /// "Enxugar depois de 1h parado": see `Store::cold_context`.
    #[serde(default = "yes")]
    lighten_idle: bool,
    /// "Resumir conversa parada", off unless asked for: see `claude::run`.
    #[serde(default)]
    idle_compact: bool,
    /// "Web e instruções no Chat", off unless asked for.
    #[serde(default)]
    web: bool,
    /// The custom agent a new Claude conversation runs as, by name (see `roles`).
    role: Option<String>,
}

fn yes() -> bool {
    true
}

#[tauri::command]
pub async fn send(
    app: AppHandle,
    conv: u64,
    // The conversation the view shows; `None` until its first message creates it.
    id: Option<String>,
    agent: String,
    text: String,
    model: Option<String>,
    opts: SendOpts,
) -> Result<String, String> {
    // Checked before a history row is created for it.
    if agent != "claude" && acp::spec(&agent).is_none() {
        return Err(format!("unknown agent: {agent}"));
    }
    let setup = Setup::new(model.clone(), &opts);
    // Fetched here instead of as parameters to stay under clippy's argument limit.
    let store = app.state::<Store>();
    // Nothing runs in a folder the user has not approved: its hooks, setup script and agent
    // config would otherwise run with no dialog, since the CLIs skip theirs when headless.
    let project = match (&id, &opts.code) {
        (Some(id), _) => store.code_of(id).map(|c| c.project),
        (None, Some(c)) => Some(c.project.clone()),
        (None, None) => None,
    };
    if let Some(p) = project
        && !app.state::<Setups>().is_trusted(&p)
    {
        // The folder goes with it: a chat reopened from the history has none in the UI.
        return Err(format!("{}:{p}", setup::UNTRUSTED));
    }
    // Read before a worktree or a history row is made for it.
    let role = match &opts.role {
        Some(name) if id.is_none() && agent == "claude" => {
            let project = opts.code.as_ref().map(|c| c.project.as_str());
            Some(
                crate::roles::find(project, name)
                    .ok_or_else(|| format!("no agent called {name} was found"))?,
            )
        }
        _ => None,
    };
    let chat = app.state::<Chat>();
    let mut chat = chat.0.lock().await;
    // Set when this message creates a worktree that has a setup script to run.
    let mut setup_run = None;
    let db = match id {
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
            if let Some(r) = &role {
                store.set_role(&id, r).map_err(|e| e.to_string())?;
            }
            if let Some(s) = setup {
                store
                    .set_code(&id, &s.project, s.worktree.as_deref(), s.branch.as_deref())
                    .map_err(|e| e.to_string())?;
            }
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
        if let Some(old) = chat.sessions.remove(&db) {
            old.shutdown().await;
        }
        store
            .set_account(&db, want.as_deref())
            .map_err(|e| e.to_string())?;
        if new_conv_seed(&store, &db) {
            store.set_seed(&db, true).map_err(|e| e.to_string())?;
        }
    }
    // A resume point left past its cache's life (see `Store::expire_resume`); its session goes.
    if store.expire_resume(&db).map_err(|e| e.to_string())?
        && let Some(old) = chat.sessions.remove(&db)
    {
        old.shutdown().await;
    }
    // Claude's cache expired while the chat sat idle: resuming would write the whole context
    // again at twice the input price. Starting from the chat's text writes far less; what is
    // lost (old tool output and reasoning) is what Claude Code itself drops after a long idle.
    let cold = (opts.lighten_idle && agent == "claude")
        .then(|| store.cold_context(&db))
        .flatten();
    if cold.is_some() {
        if let Some(old) = chat.sessions.remove(&db) {
            old.shutdown().await;
        }
        store
            .clear_agent_session(&db)
            .and_then(|()| store.set_seed(&db, true))
            .map_err(|e| e.to_string())?;
    }

    // Read before saving, so an uninstalled skill fails the send instead of being half-done.
    let seed = store.seed_of(&db);
    // Only Claude reports when it compacts (`Out::compacted`); for the others a skill asked again
    // always goes whole, since its earlier text may have been summarized away.
    let fresh = if agent == "claude" && !seed {
        store.skills_used(&db, true)
    } else {
        Vec::new()
    };
    let (send_now, again) =
        skills_to_send(&opts.skills, &store.skills_used(&db, false), &fresh, seed);
    let mut injected = Vec::new();
    for (name, asked) in send_now {
        match skills::skill_get(&name) {
            Ok(body) => injected.push((name, body)),
            Err(e) if asked => return Err(e),
            // Sent in an earlier turn and uninstalled since: nothing to send again.
            Err(_) => {}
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
        .sessions
        .get(&db)
        .is_none_or(|s| s.agent != agent || s.tx.is_closed());
    let mut prompt = text;
    if stale {
        if let Some(old) = chat.sessions.remove(&db) {
            old.shutdown().await;
        }
        // The flag goes when the new session reports its id (`Out::session`), so an agent that
        // dies first gets the transcript again on the next try.
        if seed {
            prompt = seeded(&store, &db, prompt);
        }
        chat.evict_idle().await;
        chat.sessions
            .insert(db.clone(), start(&app, &agent, conv, &db)?);
    }
    let prompt = skills::with_skills(&injected, &again, &prompt);
    let s = chat.sessions.get_mut(&db).expect("session was just set");
    // A conversation the user came back to has a new view on screen.
    s.out.conv.store(conv, Ordering::Relaxed);
    s.out.busy.store(true, Ordering::Relaxed);
    s.last_used = Instant::now();
    s.tx.send(Command::Prompt {
        text: prompt,
        setup,
        attachments: opts.attachments,
        idle_compact: opts.idle_compact,
    })
    .map_err(|_| "the agent exited; send again".to_owned())?;
    if let Some(used) = cold {
        emit(&app, conv, &db, ChatEvent::Lightened { used });
    }
    if let Some((dir, script)) = setup_run {
        setup::run(app.clone(), conv, db.clone(), dir, script);
    }
    // The UI learns the conversation's id here, since it is created on the first message.
    Ok(db)
}

#[tauri::command]
pub async fn cancel(
    chat: State<'_, Chat>,
    perms: State<'_, Permissions>,
    id: String,
) -> Result<(), ()> {
    // Its open questions are answered with "cancelled", or the agent would wait for them.
    perms.clear_for(&id);
    if let Some(s) = chat.0.lock().await.sessions.get(&id) {
        let _ = s.tx.send(Command::Cancel);
    }
    Ok(())
}

impl Chat {
    /// Ends the live session of conversation `id`, if it has one.
    pub async fn leave(&self, id: &str) {
        let mut inner = self.0.lock().await;
        if let Some(old) = inner.sessions.remove(id) {
            old.shutdown().await;
        }
    }
}

impl Inner {
    /// Makes room for one more process: while `MAX_LIVE` are alive, the idle one used least
    /// recently is closed. Busy ones stay, so the cap can be exceeded while all of them work.
    async fn evict_idle(&mut self) {
        while self.sessions.len() >= MAX_LIVE {
            let Some(oldest) = self
                .sessions
                .iter()
                .filter(|(_, s)| !s.out.busy.load(Ordering::Relaxed) && s.out.remote().is_none())
                .min_by_key(|(_, s)| s.last_used)
                .map(|(id, _)| id.clone())
            else {
                return;
            };
            if let Some(old) = self.sessions.remove(&oldest) {
                old.shutdown().await;
            }
        }
    }
}

/// What a conversation is doing right now, for a view that opens it mid-turn.
#[derive(Serialize)]
pub struct Live {
    busy: bool,
    /// The reply so far.
    text: String,
    /// Questions still waiting for an answer, as `permission` events carry them.
    perms: Vec<serde_json::Value>,
    /// The claude.ai link while Remote Control is on.
    remote: Option<String>,
}

/// Opens a conversation from the history. Its session, if one is still alive, is reused;
/// otherwise the next `send` starts the agent again with the stored session id (see `start`).
/// A turn still running is handed to the view opening it (`conv`, its number): its events
/// carried the number of the view that sent it, so another pane, or the same one after a
/// reload, ignored them, the answer never showed and the user sent it again. So is a session
/// with Remote Control on, whose turns from claude.ai can start at any time.
#[tauri::command]
pub async fn conv_open(
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    perms: State<'_, Permissions>,
    id: String,
    conv: Option<u64>,
) -> Result<Live, String> {
    // A pending seed (after redo or "Enxugar contexto") is kept: dropping it here made the agent
    // start with no context at all after the user went to another chat and came back.
    store
        .agent_of(&id)
        .ok_or_else(|| "chat not found".to_owned())?;
    let chat = chat.0.lock().await;
    let s = chat.sessions.get(&id);
    let remote = s.and_then(|s| s.out.remote());
    if let Some(s) = s
        && let Some(c) = conv
        && (remote.is_some() || s.out.busy.load(Ordering::Relaxed))
    {
        s.out.conv.store(c, Ordering::Relaxed);
    }
    let Some(s) = s.filter(|s| s.out.busy.load(Ordering::Relaxed)) else {
        return Ok(Live {
            busy: false,
            text: String::new(),
            perms: Vec::new(),
            remote,
        });
    };
    let text = s.out.reply.lock().expect("reply lock").clone();
    let perms = perms
        .waiting(&id)
        .into_iter()
        .map(|(pid, prompt)| {
            let mut v = serde_json::to_value(ChatEvent::Permission {
                id: pid,
                prompt: Box::new(prompt),
            })
            .unwrap_or_default();
            v["conv"] = serde_json::json!(conv.unwrap_or(0));
            v
        })
        .collect();
    Ok(Live {
        busy: true,
        text,
        perms,
        remote,
    })
}

/// A conversation that already has messages needs its history replayed to a fresh session.
fn new_conv_seed(store: &Store, db: &str) -> bool {
    store
        .get(db)
        .ok()
        .flatten()
        .is_some_and(|d| d.messages.iter().any(|m| m.role != "error"))
}

/// A fresh agent session catching up: the surviving messages go in as a transcript with the
/// first prompt. Tool state and reasoning from the older turns are lost; the visible dialogue is
/// kept. Used when a session cannot go on as it is: ACP's `session/load` cannot rewind to the
/// middle, and Claude's `--resume-session-at` only pays off while the cut point is cached (see
/// `Store::truncate`). Also after "Enxugar contexto" and an account switch.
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
    if store.handoff_of(db) {
        with_handoff(&prior, text)
    } else {
        with_transcript(&prior, text)
    }
}

/// The skills to put in this prompt, each with whether the user asked for it now (`true`: a
/// missing one fails the send), and the asked ones still in the agent's context (`fresh`), which
/// only get a pointer. A session started from the transcript (`seed`) has only the text, so the
/// ones sent before go again too.
fn skills_to_send(
    asked: &[String],
    used: &[String],
    fresh: &[String],
    seed: bool,
) -> (Vec<(String, bool)>, Vec<String>) {
    let mut out: Vec<(String, bool)> = Vec::new();
    let mut again: Vec<String> = Vec::new();
    for name in asked {
        if out.iter().any(|(n, _)| n == name) || again.contains(name) {
            continue;
        }
        if fresh.contains(name) {
            again.push(name.clone());
        } else {
            out.push((name.clone(), true));
        }
    }
    if seed {
        for name in used {
            if !out.iter().any(|(n, _)| n == name) {
                out.push((name.clone(), false));
            }
        }
    }
    (out, again)
}

fn with_transcript(prior: &[(bool, &str)], text: String) -> String {
    if prior.is_empty() {
        return text;
    }
    let mut out = String::from(
        "This chat continues from an earlier point. Transcript so far \
         (use it as context, do not reply to it):\n\n",
    );
    for (user, content) in prior {
        out.push_str(if *user { "User: " } else { "Assistant: " });
        out.push_str(content);
        out.push_str("\n\n");
    }
    out.push_str("---\nCurrent user message:\n");
    out.push_str(&text);
    out
}

// A handoff's transcript, after Synara's (apps/server/src/orchestration/handoff.ts): the last
// messages nearly whole, the older ones as short lines, newest first until the budget is spent.
// It goes as one uncached prompt, so a long chat drops its oldest lines instead of growing it.
const HANDOFF_RECENT: usize = 6;
const HANDOFF_RECENT_CHARS: usize = 2_400;
const HANDOFF_EARLIER_CHARS: usize = 320;
const HANDOFF_BUDGET: usize = 32_000;

fn clip_chars(text: &str, max: usize) -> String {
    let text = text.trim();
    match text.char_indices().nth(max) {
        Some((at, _)) => format!("{}…", text[..at].trim_end()),
        None => text.to_owned(),
    }
}

fn with_handoff(prior: &[(bool, &str)], text: String) -> String {
    if prior.is_empty() {
        return text;
    }
    let who = |user: bool| if user { "User" } else { "Assistant" };
    let split = prior.len().saturating_sub(HANDOFF_RECENT);
    let recent: Vec<String> = prior[split..]
        .iter()
        .map(|(u, t)| format!("{}:\n{}", who(*u), clip_chars(t, HANDOFF_RECENT_CHARS)))
        .collect();
    let mut room = HANDOFF_BUDGET.saturating_sub(recent.iter().map(|r| r.len() + 2).sum::<usize>());
    let mut earlier = Vec::new();
    for (u, t) in prior[..split].iter().rev() {
        let flat = t.split_whitespace().collect::<Vec<_>>().join(" ");
        let line = format!(
            "- {}: {}",
            who(*u),
            clip_chars(&flat, HANDOFF_EARLIER_CHARS)
        );
        if line.len() + 1 > room {
            break;
        }
        room -= line.len() + 1;
        earlier.push(line);
    }
    earlier.reverse();
    let mut out = String::from(
        "This chat was started with another AI assistant and is handed to you to continue. \
         Only the text below carries over: earlier tool calls, their results and the files read \
         are not in your context, so check the workspace again before relying on them. \
         Use it as context, do not reply to it.\n\n",
    );
    if !earlier.is_empty() || split > 0 {
        let omitted = split - earlier.len();
        if omitted > 0 {
            out.push_str(&format!("Earlier messages ({omitted} oldest left out):\n"));
        } else {
            out.push_str("Earlier messages:\n");
        }
        for line in &earlier {
            out.push_str(line);
            out.push('\n');
        }
        out.push('\n');
    }
    out.push_str("Most recent messages:\n\n");
    out.push_str(&recent.join("\n\n"));
    out.push_str("\n\n---\nCurrent user message:\n");
    out.push_str(&text);
    out
}

/// Continues the conversation `id` with another agent, in a new conversation (`Store::handoff`).
/// Returns its id.
#[tauri::command]
pub fn conv_handoff(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    agent: String,
) -> Result<String, String> {
    if agent != "claude" && acp::spec(&agent).is_none() {
        return Err(format!("unknown agent: {agent}"));
    }
    let new = store.handoff(&id, &agent).map_err(|e| e.to_string())?;
    store::changed(&app);
    Ok(new)
}

/// Continues `id` in a new conversation with the same agent, from before message `before`
/// (`Store::branch`). Returns its id.
#[tauri::command]
pub fn conv_branch(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    before: Option<i64>,
) -> Result<String, String> {
    let new = store.branch(&id, before).map_err(|e| e.to_string())?;
    store::changed(&app);
    Ok(new)
}

/// What a new chat with ACP agent `agent` offers to pick (see `acp::offer`), in the account the
/// composer shows (`None` is the active one).
#[tauri::command]
pub async fn agent_offer(
    app: AppHandle,
    agent: String,
    account: Option<String>,
) -> Result<acp::Offer, String> {
    let spec = acp::spec(&agent).ok_or_else(|| format!("unknown agent: {agent}"))?;
    let accounts = app.state::<Accounts>();
    let id = account.unwrap_or_else(|| accounts.active(&agent));
    let home = (id != accounts::MAIN)
        .then(|| accounts.dir(&agent, Some(&id)))
        .flatten();
    let cwd = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("chat");
    std::fs::create_dir_all(&cwd).map_err(|e| e.to_string())?;
    acp::offer(spec, cwd, home).await
}

/// Turns Remote Control on or off for a Claude conversation (`conv` is the view showing it).
/// Answers the claude.ai link while on. The session must already hold the whole chat: a
/// pending transcript or resume point only goes to Claude with the next message sent here.
/// `name` is how claude.ai lists it; `model` and `opts` are what a send would carry, so a
/// process started here is the one the next prompt uses.
#[tauri::command]
pub async fn remote_control(
    app: AppHandle,
    conv: u64,
    id: String,
    on: bool,
    name: String,
    model: Option<String>,
    opts: SendOpts,
) -> Result<Option<String>, String> {
    let store = app.state::<Store>();
    if store.agent_of(&id).as_deref() != Some("claude") {
        return Err("only Claude has Remote Control".to_owned());
    }
    if on && (store.seed_of(&id) || store.resume_at(&id).is_some()) {
        return Err("send a message here first, then turn Remote Control on".to_owned());
    }
    let chat = app.state::<Chat>();
    let rx = {
        let mut chat = chat.0.lock().await;
        let alive = chat
            .sessions
            .get(&id)
            .is_some_and(|s| s.agent == "claude" && !s.tx.is_closed());
        if !alive {
            if !on {
                return Ok(None);
            }
            if let Some(old) = chat.sessions.remove(&id) {
                old.shutdown().await;
            }
            chat.evict_idle().await;
            chat.sessions
                .insert(id.clone(), start(&app, "claude", conv, &id)?);
        }
        let s = chat.sessions.get_mut(&id).expect("session was just set");
        if s.out.busy.load(Ordering::Relaxed) {
            return Err("wait for the reply to finish".to_owned());
        }
        s.out.conv.store(conv, Ordering::Relaxed);
        s.last_used = Instant::now();
        let (tx, rx) = tokio::sync::oneshot::channel();
        s.tx.send(Command::Remote {
            on,
            name,
            setup: Box::new(Setup::new(model, &opts)),
            done: tx,
        })
        .map_err(|_| "the session has ended".to_owned())?;
        rx
    };
    // The lock is not held while `claude` registers with claude.ai.
    match tokio::time::timeout(REMOTE_WAIT, rx).await {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => Err("wait for the reply to finish".to_owned()),
        Err(_) => Err("claude.ai did not answer in time".to_owned()),
    }
}

const REMOTE_WAIT: Duration = Duration::from_secs(60);

/// Deletes the message `from` and all after it so the UI can send the turn again. A live
/// session is closed; the next one resumes at the reply before the cut, or catches up from the
/// text (see `Store::truncate` and `seeded`).
#[tauri::command]
pub async fn conv_truncate(
    app: AppHandle,
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    id: String,
    from: i64,
) -> Result<(), String> {
    let mut chat = chat.0.lock().await;
    if let Some(old) = chat.sessions.remove(&id) {
        old.shutdown().await;
    }
    let (gone, kept) = store.truncate(&id, from).map_err(|e| e.to_string())?;
    snapshot::forget(store.code_of(&id), gone);
    store.set_seed(&id, !kept).map_err(|e| e.to_string())?;
    store::changed(&app);
    Ok(())
}

/// "Enxugar contexto". Every request rereads the whole context, tool output included, so a long
/// working session costs more per turn the longer it gets. While Claude's cache is warm and its
/// process alive, Claude summarizes the session itself (`/compact`): the summary request reads
/// the conversation from the cache and keeps what the tools found. Otherwise, or if that fails,
/// the agent's session restarts with only the conversation's text (see `seeded`), with no model
/// call: the next prompt carries the transcript. The history on screen stays either way.
/// Answers whether Claude summarized it.
#[tauri::command]
pub async fn conv_lighten(
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    id: String,
) -> Result<bool, String> {
    let mut asked = None;
    {
        let inner = chat.0.lock().await;
        if let Some(s) = inner.sessions.get(&id) {
            if s.out.busy.load(Ordering::Relaxed) {
                return Err("wait for the reply to finish".to_owned());
            }
            let (tx, rx) = tokio::sync::oneshot::channel();
            if s.agent == "claude"
                && store.cache_warm(&id)
                && s.tx.send(Command::Compact(tx)).is_ok()
            {
                asked = Some(rx);
            }
        }
    }
    // The lock is not held while Claude writes the summary: other chats go on meanwhile.
    if let Some(rx) = asked
        && let Ok(Ok(Ok(_))) = tokio::time::timeout(COMPACT_WAIT, rx).await
    {
        return Ok(true);
    }
    lighten_from_text(&chat, &store, &id).await.map(|()| false)
}

/// How long "Enxugar contexto" waits for Claude's summary before restarting from the text.
const COMPACT_WAIT: Duration = Duration::from_secs(300);

async fn lighten_from_text(chat: &Chat, store: &Store, id: &str) -> Result<(), String> {
    let mut inner = chat.0.lock().await;
    if inner
        .sessions
        .get(id)
        .is_some_and(|s| s.out.busy.load(Ordering::Relaxed))
    {
        return Err("wait for the reply to finish".to_owned());
    }
    if let Some(old) = inner.sessions.remove(id) {
        old.shutdown().await;
    }
    store
        .clear_agent_session(id)
        .and_then(|()| store.set_seed(id, true))
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct Rewound {
    /// Whether the project's files were put back too.
    files: bool,
    /// Whether the agent's session goes on from the chosen point (see `Store::truncate`)
    /// instead of starting with a fresh context.
    resumed: bool,
}

/// "Voltar até aqui": the message `from` and everything after it go, and in Código mode the
/// files return to how they were before it. While the cut point is still cached the agent's
/// session resumes there, with what it knew up to it, for about a cache read (see
/// `Store::truncate`). Otherwise the session is dropped and nothing is replayed (unlike
/// regenerate): the next turn starts with a fresh context, so a rewind never rewrites the old
/// one.
#[tauri::command]
pub async fn conv_rewind(
    app: AppHandle,
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    id: String,
    from: i64,
) -> Result<Rewound, String> {
    let mut chat = chat.0.lock().await;
    if let Some(old) = chat.sessions.remove(&id) {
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
    let (gone, resumed) = store.truncate(&id, from).map_err(|e| e.to_string())?;
    snapshot::forget(store.code_of(&id), gone);
    store.set_seed(&id, false).map_err(|e| e.to_string())?;
    store::changed(&app);
    Ok(Rewound { files, resumed })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skills_go_whole_unless_still_in_context() {
        let v = |a: &[&str]| a.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>();
        // Still in context: a pointer. Compacted away or never sent: the whole text, once.
        assert_eq!(
            skills_to_send(
                &v(&["a", "b", "b", "c"]),
                &v(&["a", "c"]),
                &v(&["a"]),
                false
            ),
            (
                vec![("b".to_owned(), true), ("c".to_owned(), true)],
                v(&["a"])
            )
        );
        // From the transcript: the asked ones first (required), then the earlier ones (optional).
        assert_eq!(
            skills_to_send(&v(&["a"]), &v(&["a", "c", "c"]), &[], true),
            (
                vec![("a".to_owned(), true), ("c".to_owned(), false)],
                vec![]
            )
        );
        assert_eq!(
            skills_to_send(&[], &v(&["a"]), &v(&["a"]), false),
            (vec![], vec![])
        );
    }

    #[test]
    fn handoff_keeps_recent_messages_and_shortens_old_ones() {
        assert_eq!(with_handoff(&[], "oi".into()), "oi");
        let long = "x".repeat(5_000);
        let mut prior: Vec<(bool, &str)> = vec![(true, "first   question\nwith lines")];
        prior.extend(std::iter::repeat_n((false, long.as_str()), 6));
        let t = with_handoff(&prior, "next".into());
        assert!(t.contains("Earlier messages:\n- User: first question with lines\n"));
        assert!(t.contains(&format!(
            "Assistant:\n{}…",
            "x".repeat(HANDOFF_RECENT_CHARS)
        )));
        assert!(!t.contains(&"x".repeat(HANDOFF_RECENT_CHARS + 1)));
        assert!(t.ends_with("Current user message:\nnext"));
    }

    #[test]
    fn handoff_drops_the_oldest_lines_past_the_budget() {
        let line = "y".repeat(400);
        let prior: Vec<(bool, &str)> = std::iter::repeat_n((true, line.as_str()), 500).collect();
        let t = with_handoff(&prior, "c".into());
        assert!(t.len() < HANDOFF_BUDGET + 1_000);
        assert!(t.contains("oldest left out"));
    }

    #[test]
    fn transcript_prefixes_only_when_there_is_history() {
        assert_eq!(with_transcript(&[], "oi".into()), "oi");
        let t = with_transcript(&[(true, "a"), (false, "b")], "c".into());
        assert!(t.contains(
            "User: a

Assistant: b

"
        ));
        assert!(t.ends_with(
            "Current user message:
c"
        ));
    }
}
