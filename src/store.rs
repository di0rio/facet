//! Conversation history in one local SQLite file. The chat layer writes here as events happen
//! (see `chat.rs`), so history never depends on what the UI managed to send before closing.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

/// One entry per schema version; `PRAGMA user_version` says how many already ran. Add a new
/// string at the end to evolve the schema, and never edit an old one.
const MIGRATIONS: &[&str] = &[
    "
    CREATE TABLE conversations (
        id            TEXT PRIMARY KEY,
        agent         TEXT NOT NULL,
        model         TEXT,
        title         TEXT NOT NULL,
        agent_session TEXT,
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL
    );
    CREATE TABLE messages (
        id         INTEGER PRIMARY KEY,
        conv_id    TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role       TEXT NOT NULL CHECK (role IN ('user', 'agent', 'error')),
        content    TEXT NOT NULL,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX messages_conv ON messages(conv_id, id);
    CREATE INDEX conversations_updated ON conversations(updated_at DESC);
",
    // Token counts the agent reported for a turn; NULL when it reported none.
    "
    ALTER TABLE messages ADD COLUMN tokens_in   INTEGER;
    ALTER TABLE messages ADD COLUMN cache_write INTEGER;
    ALTER TABLE messages ADD COLUMN cache_read  INTEGER;
    ALTER TABLE messages ADD COLUMN tokens_out  INTEGER;
",
    // What was attached to a user message (name, mime, size as JSON; never the bytes).
    "ALTER TABLE messages ADD COLUMN attachments TEXT;",
    // Código mode: the folder the agent works in, and the worktree made for the conversation.
    "
    ALTER TABLE conversations ADD COLUMN mode             TEXT NOT NULL DEFAULT 'chat';
    ALTER TABLE conversations ADD COLUMN project_dir      TEXT;
    ALTER TABLE conversations ADD COLUMN worktree_dir     TEXT;
    ALTER TABLE conversations ADD COLUMN worktree_branch  TEXT;
",
    // Skills (/name) the user attached to a message, as a JSON list of names; the SKILL.md
    // body went to the agent once and is never stored.
    "ALTER TABLE messages ADD COLUMN skills TEXT;",
    // The agent account (accounts.rs) the conversation was started with: the agent's session
    // lives inside that account's home, so resuming has to use the same one. NULL = principal.
    "ALTER TABLE conversations ADD COLUMN account TEXT;",
    // Código mode: the commit that holds the working tree as it was before a user message,
    // so "Voltar até aqui" can put the files back (see snapshot.rs). NULL = nothing to restore.
    "ALTER TABLE messages ADD COLUMN snapshot TEXT;",
    // Saved prompts: text the user inserts in the message box, with three to start from. They
    // live in the table, so deleting one sticks (this migration runs only once).
    "
    CREATE TABLE prompts (
        id   INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        body TEXT NOT NULL
    );
    INSERT INTO prompts (name, body) VALUES
        ('Review changes', 'Review the changes I made in this project. Point out bugs, risks and parts that could be simpler, from most to least serious.'),
        ('Write tests', 'Write tests for the code we just touched. Cover the normal path, the edge cases and the errors, in the style of the tests already here.'),
        ('Explain code', 'Explain how this code works, step by step and in plain language. Say where it is used and what can go wrong.');
",
    // The context size the agent last reported and when (ms): a conversation idle past the
    // prompt cache's lifetime would otherwise resend all of it at the cache-write price.
    "
    ALTER TABLE conversations ADD COLUMN context_used INTEGER;
    ALTER TABLE conversations ADD COLUMN context_at   INTEGER;
",
    // The next fresh session gets the chat's text as context (after a regenerate, a lighten or
    // an account switch). Kept until that session reports its id: in memory it was lost when the
    // agent died first or the app closed, and the agent then started with no context at all.
    "ALTER TABLE conversations ADD COLUMN seed INTEGER NOT NULL DEFAULT 0;",
    // Claude's id for the last text message of a reply in its own session, and the one a
    // conversation cut by regenerate, edit or rewind resumes at (`--resume-session-at`), until
    // `resume_by` (ms): past it the point's cache has expired.
    "
    ALTER TABLE messages ADD COLUMN agent_uuid TEXT;
    ALTER TABLE conversations ADD COLUMN resume_at TEXT;
    ALTER TABLE conversations ADD COLUMN resume_by INTEGER;
",
    // Sidebar flags set by the user: pinned rows stay on top, archived ones leave the list.
    "
    ALTER TABLE conversations ADD COLUMN pinned   INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
",
];

/// Claude Code's prompt cache lives one hour (subscription default); past it, every token of
/// the context is written again at twice the input price.
const CACHE_TTL_MS: i64 = 60 * 60 * 1000;
/// Below this a cold resend costs little, and the transcript would not be much smaller.
const COLD_MIN_TOKENS: u64 = 50_000;
/// How recent a cut message must be for its session to resume at the reply before it. The
/// cache entry holding that prefix was last read when the cut message was sent (later turns read
/// longer entries and leave it to expire), so its age is measured from then, with a margin under
/// `CACHE_TTL_MS`.
const RESUME_WARM_MS: i64 = 55 * 60 * 1000;

/// Whether to restart a conversation from its text instead of resuming it: the cache has
/// expired, the context is big, and the chat's own text (about 4 characters per token) is under
/// half of it, so the rest is tool output and reasoning that would be rewritten for nothing.
fn should_lighten(used: u64, idle_ms: i64, transcript_chars: u64) -> bool {
    idle_ms >= CACHE_TTL_MS && used >= COLD_MIN_TOKENS && transcript_chars / 4 < used / 2
}

const TITLE_MAX: usize = 60;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConvSummary {
    pub id: String,
    pub agent: String,
    pub title: String,
    pub updated_at: i64,
    /// Has a worktree that still exists, so the menu can offer to remove it.
    pub worktree: bool,
    /// The Código project folder; the sidebar groups conversations by it.
    pub project: Option<String>,
    pub pinned: bool,
    pub archived: bool,
}

/// Tokens one turn spent, as the agent reported them. `tokens_in` is the uncached input;
/// the prompt's real size is `tokens_in + cache_write + cache_read`.
#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TurnUsage {
    pub tokens_in: u64,
    pub cache_write: u64,
    pub cache_read: u64,
    pub tokens_out: u64,
}

/// An attachment as the history remembers it: enough for a chip, never the file itself.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct AttachmentMeta {
    pub name: String,
    pub mime: String,
    pub size: u64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: i64,
    pub role: String,
    pub content: String,
    pub created_at: i64,
    pub usage: Option<TurnUsage>,
    pub attachments: Vec<AttachmentMeta>,
    pub skills: Vec<String>,
}

#[derive(Serialize, Debug)]
pub struct ConvDetail {
    pub conv: Conv,
    pub messages: Vec<Message>,
    /// Sum over the turns that reported usage; `None` when none did.
    pub totals: Option<TurnUsage>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Conv {
    pub id: String,
    pub agent: String,
    pub model: Option<String>,
    pub title: String,
    pub updated_at: i64,
    /// `chat` or `code`.
    pub mode: String,
    pub project: Option<String>,
    pub worktree: Option<String>,
    pub branch: Option<String>,
    /// Id of the account it runs under; `None` is the principal.
    pub account: Option<String>,
}

/// Where a Código conversation runs.
#[derive(Debug, PartialEq)]
pub struct CodeInfo {
    pub project: String,
    pub worktree: Option<String>,
    pub branch: Option<String>,
}

/// The volume is tiny (a person typing), so one connection behind a plain mutex is enough.
/// Calls are short and never held across an `await`.
pub struct Store(Mutex<Connection>);

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// Sortable by creation time, unique without pulling in a uuid crate: milliseconds plus 64
/// random bits (`RandomState` is seeded randomly per instance).
fn new_id() -> String {
    let random = RandomState::new().build_hasher().finish();
    format!("{:011x}{random:016x}", now_ms())
}

/// Eight random hex digits, for names a person sees (worktree folder and branch).
pub fn short_id() -> String {
    new_id()[11..19].to_owned()
}

/// First user message as a title: whitespace collapsed, cut on a word boundary.
pub fn make_title(text: &str) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= TITLE_MAX {
        return flat;
    }
    // Leave room for the ellipsis so the whole title stays within the limit.
    let head: String = flat.chars().take(TITLE_MAX - 1).collect();
    // Only back up to a space if the cut landed mid-word.
    let cut = if flat.chars().nth(TITLE_MAX - 1) == Some(' ') {
        head.as_str()
    } else {
        head.rsplit_once(' ')
            .map_or(head.as_str(), |(words, _)| words)
    };
    format!("{}…", cut.trim_end())
}

/// Turns user text into a LIKE pattern that matches it literally.
fn like_pattern(query: &str) -> String {
    let mut p = String::from("%");
    for c in query.chars() {
        if matches!(c, '\\' | '%' | '_') {
            p.push('\\');
        }
        p.push(c);
    }
    p.push('%');
    p
}

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::init(Connection::open(path)?)
    }

    fn init(mut conn: Connection) -> rusqlite::Result<Self> {
        // WAL: a crash or a kill mid-write never corrupts the history. Cascades need
        // foreign keys on, which SQLite leaves off by default.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let done: usize = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(done) {
            let tx = conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", i + 1)?;
            tx.commit()?;
        }
        Ok(Self(Mutex::new(conn)))
    }

    fn db(&self) -> MutexGuard<'_, Connection> {
        // A panic while holding the lock can't leave the file half-written (SQLite is
        // transactional), so the connection is still good.
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn create_conv(
        &self,
        agent: &str,
        model: Option<&str>,
        title: &str,
    ) -> rusqlite::Result<String> {
        let id = new_id();
        let now = now_ms();
        self.db().execute(
            "INSERT INTO conversations (id, agent, model, title, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![id, agent, model, title, now],
        )?;
        Ok(id)
    }

    /// Also moves the conversation to the top of the list.
    pub fn add_message(
        &self,
        conv_id: &str,
        role: &str,
        content: &str,
        usage: Option<TurnUsage>,
    ) -> rusqlite::Result<()> {
        self.insert_message(conv_id, role, content, usage, None, None)
            .map(drop)
    }

    /// An agent reply. `uuid` is Claude's id for its last message with text in the agent's own
    /// session, where a cut conversation resumes (see `truncate`).
    pub fn add_reply(
        &self,
        conv_id: &str,
        content: &str,
        usage: Option<TurnUsage>,
        uuid: Option<&str>,
    ) -> rusqlite::Result<()> {
        let id = self.insert_message(conv_id, "agent", content, usage, None, None)?;
        self.db().execute(
            "UPDATE messages SET agent_uuid = ?2 WHERE id = ?1",
            params![id, uuid],
        )?;
        Ok(())
    }

    pub fn add_user_message(
        &self,
        conv_id: &str,
        content: &str,
        attachments: &[AttachmentMeta],
        skills: &[String],
    ) -> rusqlite::Result<i64> {
        let json = (!attachments.is_empty())
            .then(|| serde_json::to_string(attachments).unwrap_or_default());
        let skills =
            (!skills.is_empty()).then(|| serde_json::to_string(skills).unwrap_or_default());
        self.insert_message(conv_id, "user", content, None, json, skills)
    }

    /// Skills already sent in this conversation: they are in the agent's context, so they are
    /// not injected again.
    pub fn skills_used(&self, conv_id: &str) -> Vec<String> {
        let db = self.db();
        let Ok(mut q) =
            db.prepare("SELECT skills FROM messages WHERE conv_id = ?1 AND skills IS NOT NULL")
        else {
            return Vec::new();
        };
        let rows = q.query_map([conv_id], |r| r.get::<_, String>(0));
        rows.into_iter()
            .flatten()
            .flatten()
            .filter_map(|j| serde_json::from_str::<Vec<String>>(&j).ok())
            .flatten()
            .collect()
    }

    fn insert_message(
        &self,
        conv_id: &str,
        role: &str,
        content: &str,
        usage: Option<TurnUsage>,
        attachments: Option<String>,
        skills: Option<String>,
    ) -> rusqlite::Result<i64> {
        let now = now_ms();
        let mut db = self.db();
        let tx = db.transaction()?;
        tx.execute(
            "INSERT INTO messages
                 (conv_id, role, content, created_at, tokens_in, cache_write, cache_read, tokens_out, attachments, skills)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                conv_id,
                role,
                content,
                now,
                usage.map(|u| u.tokens_in),
                usage.map(|u| u.cache_write),
                usage.map(|u| u.cache_read),
                usage.map(|u| u.tokens_out),
                attachments,
                skills,
            ],
        )?;
        let id = tx.last_insert_rowid();
        tx.execute(
            "UPDATE conversations SET updated_at = ?2 WHERE id = ?1",
            params![conv_id, now],
        )?;
        tx.commit()?;
        Ok(id)
    }

    pub fn set_snapshot(&self, message_id: i64, sha: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE messages SET snapshot = ?2 WHERE id = ?1",
            params![message_id, sha],
        )?;
        Ok(())
    }

    pub fn snapshot_of(&self, conv_id: &str, message_id: i64) -> Option<String> {
        self.db()
            .query_row(
                "SELECT snapshot FROM messages WHERE conv_id = ?1 AND id = ?2",
                params![conv_id, message_id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten()
            .flatten()
    }

    pub fn set_model(&self, conv_id: &str, model: Option<&str>) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET model = ?2 WHERE id = ?1",
            params![conv_id, model],
        )?;
        Ok(())
    }

    pub fn account_of(&self, conv_id: &str) -> Option<String> {
        self.db()
            .query_row(
                "SELECT account FROM conversations WHERE id = ?1",
                [conv_id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten()
            .flatten()
    }

    /// Moving a conversation to another account drops the agent session: it lives inside the
    /// old account's home, so the new one starts fresh (and is caught up from the history).
    pub fn set_account(&self, conv_id: &str, account: Option<&str>) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET account = ?2, agent_session = NULL, resume_at = NULL
             WHERE id = ?1",
            params![conv_id, account],
        )?;
        Ok(())
    }

    /// A session that reports its id has started, so a pending seed went into it.
    pub fn set_agent_session(&self, conv_id: &str, session: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET agent_session = ?2, seed = 0 WHERE id = ?1",
            params![conv_id, session],
        )?;
        Ok(())
    }

    /// After its worktree is removed the conversation runs in the project itself: a path left
    /// here sent every later message to a folder that no longer exists. The agent's session was
    /// recorded under the worktree's folder, so the next one starts from the chat's text.
    pub fn clear_worktree(&self, conv_id: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations
             SET worktree_dir = NULL, worktree_branch = NULL, agent_session = NULL,
                 resume_at = NULL, seed = 1
             WHERE id = ?1",
            [conv_id],
        )?;
        Ok(())
    }

    pub fn set_context(&self, conv_id: &str, used: u64) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET context_used = ?2, context_at = ?3 WHERE id = ?1",
            params![conv_id, used, now_ms()],
        )?;
        Ok(())
    }

    /// The context tokens a fresh session from the text would avoid rewriting, when resuming
    /// this conversation now would rewrite them (see `should_lighten`); `None` otherwise.
    pub fn cold_context(&self, conv_id: &str) -> Option<u64> {
        let db = self.db();
        let (used, at): (u64, i64) = db
            .query_row(
                "SELECT context_used, context_at FROM conversations
                 WHERE id = ?1 AND context_used IS NOT NULL AND context_at IS NOT NULL",
                [conv_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok()?;
        let chars: u64 = db
            .query_row(
                "SELECT COALESCE(SUM(length(content)), 0) FROM messages
                 WHERE conv_id = ?1 AND role != 'error'",
                [conv_id],
                |r| r.get(0),
            )
            .ok()?;
        should_lighten(used, now_ms() - at, chars).then_some(used)
    }

    /// The last turn is recent enough that its context is still in the prompt cache.
    pub fn cache_warm(&self, conv_id: &str) -> bool {
        self.db()
            .query_row(
                "SELECT context_at FROM conversations WHERE id = ?1",
                [conv_id],
                |r| r.get::<_, Option<i64>>(0),
            )
            .ok()
            .flatten()
            .is_some_and(|at| now_ms() - at < RESUME_WARM_MS)
    }

    /// `seed` is 0 (none), 1 (the whole transcript) or 2 (a handoff's shortened one), so turning
    /// it on keeps a pending handoff's kind.
    pub fn set_seed(&self, conv_id: &str, seed: bool) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET seed = CASE WHEN ?2 THEN MAX(seed, 1) ELSE 0 END
             WHERE id = ?1",
            params![conv_id, seed],
        )?;
        Ok(())
    }

    /// A handoff still waiting for the new agent's first session (see `handoff`).
    pub fn handoff_of(&self, conv_id: &str) -> bool {
        self.db()
            .query_row(
                "SELECT seed = 2 FROM conversations WHERE id = ?1",
                [conv_id],
                |r| r.get(0),
            )
            .unwrap_or(false)
    }

    /// A copy of the conversation for `agent`, in the same folder and worktree. The original is
    /// left as it was, so it can still resume its own session later. Its messages go to the new
    /// agent as a shortened transcript with the first prompt (seed 2). Errors and "Voltar até
    /// aqui" snapshots stay behind: the snapshots belong to the original's turns.
    pub fn handoff(&self, src: &str, agent: &str) -> rusqlite::Result<String> {
        let id = new_id();
        let mut db = self.db();
        let tx = db.transaction()?;
        let n = tx.execute(
            "INSERT INTO conversations (id, agent, title, created_at, updated_at, mode,
                                        project_dir, worktree_dir, worktree_branch, seed)
             SELECT ?2, ?3, title, ?4, ?4, mode, project_dir, worktree_dir, worktree_branch, 2
             FROM conversations WHERE id = ?1",
            params![src, id, agent, now_ms()],
        )?;
        if n == 0 {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        tx.execute(
            "INSERT INTO messages (conv_id, role, content, created_at, attachments, skills)
             SELECT ?2, role, content, created_at, attachments, skills FROM messages
             WHERE conv_id = ?1 AND role != 'error' ORDER BY id",
            params![src, id],
        )?;
        tx.commit()?;
        Ok(id)
    }

    /// A new conversation with the same agent holding `src` up to, not including, message
    /// `before` (all of it when `None`). It starts like a handoff (seed 2): the copied messages
    /// reach the agent once, as a shortened transcript; the original keeps its own session.
    pub fn branch(&self, src: &str, before: Option<i64>) -> rusqlite::Result<String> {
        let id = new_id();
        let mut db = self.db();
        let tx = db.transaction()?;
        let n = tx.execute(
            "INSERT INTO conversations (id, agent, model, title, created_at, updated_at, mode,
                                        project_dir, worktree_dir, worktree_branch, account, seed)
             SELECT ?2, agent, model, title || ' (branch)', ?3, ?3, mode, project_dir,
                    worktree_dir, worktree_branch, account, 2
             FROM conversations WHERE id = ?1",
            params![src, id, now_ms()],
        )?;
        if n == 0 {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        tx.execute(
            "INSERT INTO messages (conv_id, role, content, created_at, attachments, skills)
             SELECT ?2, role, content, created_at, attachments, skills FROM messages
             WHERE conv_id = ?1 AND role != 'error' AND (?3 IS NULL OR id < ?3) ORDER BY id",
            params![src, id, before],
        )?;
        tx.commit()?;
        Ok(id)
    }

    /// Whether a conversation other than `conv_id` runs in this worktree (after a handoff).
    pub fn worktree_shared(&self, conv_id: &str, worktree: &str) -> bool {
        self.db()
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM conversations WHERE worktree_dir = ?2 AND id != ?1)",
                params![conv_id, worktree],
                |r| r.get(0),
            )
            .unwrap_or(false)
    }

    pub fn seed_of(&self, conv_id: &str) -> bool {
        self.db()
            .query_row(
                "SELECT seed FROM conversations WHERE id = ?1",
                [conv_id],
                |r| r.get(0),
            )
            .unwrap_or(false)
    }

    pub fn clear_agent_session(&self, conv_id: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET agent_session = NULL, resume_at = NULL WHERE id = ?1",
            [conv_id],
        )?;
        Ok(())
    }

    /// Where the next `claude` process resumes the session (see `truncate`), until a turn ran.
    pub fn resume_at(&self, conv_id: &str) -> Option<String> {
        self.db()
            .query_row(
                "SELECT resume_at FROM conversations WHERE id = ?1",
                [conv_id],
                |r| r.get(0),
            )
            .ok()
            .flatten()
    }

    /// A resume point the user took too long to send from: resuming there now would write the
    /// whole prefix again at the cache-write price. The session goes, as before resume points
    /// existed: "Voltar até aqui" starts with a fresh context. Regenerate and edit send right
    /// after the cut, so in practice only a rewind gets here. Answers whether it went.
    pub fn expire_resume(&self, conv_id: &str) -> rusqlite::Result<bool> {
        let n = self.db().execute(
            "UPDATE conversations SET agent_session = NULL, resume_at = NULL
             WHERE id = ?1 AND resume_at IS NOT NULL AND resume_by <= ?2",
            params![conv_id, now_ms()],
        )?;
        Ok(n > 0)
    }

    /// The point was used: from now on a plain `--resume` continues the branch it started.
    pub fn clear_resume_at(&self, conv_id: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET resume_at = NULL WHERE id = ?1",
            [conv_id],
        )?;
        Ok(())
    }

    pub fn agent_session(&self, conv_id: &str) -> Option<String> {
        self.db()
            .query_row(
                "SELECT agent_session FROM conversations WHERE id = ?1",
                [conv_id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten()
            .flatten()
    }

    /// The CLI session ids already in the history for `agent`, so an import never doubles one.
    pub fn agent_sessions(&self, agent: &str) -> std::collections::HashSet<String> {
        let db = self.db();
        let Ok(mut st) = db.prepare(
            "SELECT agent_session FROM conversations WHERE agent = ?1 AND agent_session IS NOT NULL",
        ) else {
            return Default::default();
        };
        st.query_map([agent], |r| r.get(0))
            .map(|rows| rows.flatten().collect())
            .unwrap_or_default()
    }

    /// A conversation from a CLI's own files, with its dates, in one transaction. It is a Código
    /// conversation in its original folder when that folder still exists.
    pub fn import_conv(&self, p: &crate::import::Parsed) -> rusqlite::Result<String> {
        let id = new_id();
        let mut db = self.db();
        let tx = db.transaction()?;
        let dir = p.cwd.as_deref().filter(|d| Path::new(d).is_dir());
        tx.execute(
            "INSERT INTO conversations
                 (id, agent, title, agent_session, created_at, updated_at, mode, project_dir)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                p.agent,
                p.title,
                p.session,
                p.created,
                p.updated,
                if dir.is_some() { "code" } else { "chat" },
                dir
            ],
        )?;
        for (user, text, at) in &p.messages {
            tx.execute(
                "INSERT INTO messages (conv_id, role, content, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![id, if *user { "user" } else { "agent" }, text, at],
            )?;
        }
        tx.commit()?;
        Ok(id)
    }

    pub fn set_code(
        &self,
        conv_id: &str,
        project: &str,
        worktree: Option<&str>,
        branch: Option<&str>,
    ) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations
             SET mode = 'code', project_dir = ?2, worktree_dir = ?3, worktree_branch = ?4
             WHERE id = ?1",
            params![conv_id, project, worktree, branch],
        )?;
        Ok(())
    }

    /// Every project and worktree folder a Código conversation uses.
    pub fn code_dirs(&self) -> Vec<String> {
        let db = self.db();
        let Ok(mut st) = db.prepare(
            "SELECT project_dir FROM conversations WHERE mode = 'code' AND project_dir IS NOT NULL
             UNION SELECT worktree_dir FROM conversations WHERE mode = 'code' AND worktree_dir IS NOT NULL",
        ) else {
            return Vec::new();
        };
        st.query_map([], |r| r.get(0))
            .map(|rows| rows.flatten().collect())
            .unwrap_or_default()
    }

    /// `None` for a plain chat.
    pub fn code_of(&self, conv_id: &str) -> Option<CodeInfo> {
        self.db()
            .query_row(
                "SELECT project_dir, worktree_dir, worktree_branch FROM conversations
                 WHERE id = ?1 AND mode = 'code' AND project_dir IS NOT NULL",
                [conv_id],
                |r| {
                    Ok(CodeInfo {
                        project: r.get(0)?,
                        worktree: r.get(1)?,
                        branch: r.get(2)?,
                    })
                },
            )
            .optional()
            .ok()
            .flatten()
    }

    pub fn agent_of(&self, conv_id: &str) -> Option<String> {
        self.db()
            .query_row(
                "SELECT agent FROM conversations WHERE id = ?1",
                [conv_id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten()
    }

    pub fn list(&self, query: Option<&str>) -> rusqlite::Result<Vec<ConvSummary>> {
        let pattern = query
            .map(str::trim)
            .filter(|q| !q.is_empty())
            .map(like_pattern);
        let db = self.db();
        let mut stmt = db.prepare(
            "SELECT c.id, c.agent, c.title, c.updated_at, c.worktree_dir, c.project_dir, c.pinned, c.archived
             FROM conversations c
             WHERE ?1 IS NULL
                OR c.title LIKE ?1 ESCAPE '\\'
                OR EXISTS (SELECT 1 FROM messages m
                           WHERE m.conv_id = c.id AND m.content LIKE ?1 ESCAPE '\\')
             ORDER BY c.updated_at DESC, c.rowid DESC",
        )?;
        stmt.query_map([pattern], |r| {
            Ok(ConvSummary {
                id: r.get(0)?,
                agent: r.get(1)?,
                title: r.get(2)?,
                updated_at: r.get(3)?,
                worktree: r
                    .get::<_, Option<String>>(4)?
                    .is_some_and(|w| Path::new(&w).is_dir()),
                project: r.get(5)?,
                pinned: r.get(6)?,
                archived: r.get(7)?,
            })
        })?
        .collect()
    }

    pub fn get(&self, id: &str) -> rusqlite::Result<Option<ConvDetail>> {
        let db = self.db();
        let conv = db
            .query_row(
                "SELECT id, agent, model, title, updated_at, mode, project_dir, worktree_dir,
                        worktree_branch, account
                 FROM conversations WHERE id = ?1",
                [id],
                |r| {
                    Ok(Conv {
                        id: r.get(0)?,
                        agent: r.get(1)?,
                        model: r.get(2)?,
                        title: r.get(3)?,
                        updated_at: r.get(4)?,
                        mode: r.get(5)?,
                        project: r.get(6)?,
                        worktree: r.get(7)?,
                        branch: r.get(8)?,
                        account: r.get(9)?,
                    })
                },
            )
            .optional()?;
        let Some(conv) = conv else {
            return Ok(None);
        };
        let messages = db
            .prepare(
                "SELECT id, role, content, created_at, tokens_in, cache_write, cache_read, tokens_out, attachments, skills
                 FROM messages WHERE conv_id = ?1 ORDER BY id",
            )?
            .query_map([id], |r| {
                let usage = match (r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?) {
                    (Some(tokens_in), Some(cache_write), Some(cache_read), Some(tokens_out)) => {
                        Some(TurnUsage {
                            tokens_in,
                            cache_write,
                            cache_read,
                            tokens_out,
                        })
                    }
                    _ => None,
                };
                Ok(Message {
                    id: r.get(0)?,
                    role: r.get(1)?,
                    content: r.get(2)?,
                    created_at: r.get(3)?,
                    usage,
                    attachments: r
                        .get::<_, Option<String>>(8)?
                        .and_then(|j| serde_json::from_str(&j).ok())
                        .unwrap_or_default(),
                    skills: r
                        .get::<_, Option<String>>(9)?
                        .and_then(|j| serde_json::from_str(&j).ok())
                        .unwrap_or_default(),
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let totals = messages
            .iter()
            .filter_map(|m| m.usage)
            .reduce(|a, b| TurnUsage {
                tokens_in: a.tokens_in + b.tokens_in,
                cache_write: a.cache_write + b.cache_write,
                cache_read: a.cache_read + b.cache_read,
                tokens_out: a.tokens_out + b.tokens_out,
            });
        Ok(Some(ConvDetail {
            conv,
            messages,
            totals,
        }))
    }

    /// User messages per local day. `days` limits the range to today and the `days - 1`
    /// before it; `None` means everything.
    pub fn activity(&self, days: Option<u32>) -> rusqlite::Result<Activity> {
        let since = days.map(|d| format!("-{} days", d.saturating_sub(1)));
        let db = self.db();
        // `?1 IS NULL` keeps one statement for both cases.
        let mut stmt = db.prepare(
            "SELECT date(created_at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*)
             FROM messages
             WHERE role = 'user'
               AND (?1 IS NULL OR day >= date('now', 'localtime', ?1))
             GROUP BY day ORDER BY day",
        )?;
        let days: Vec<DayCount> = stmt
            .query_map([since.as_deref()], |r| {
                Ok(DayCount {
                    date: r.get(0)?,
                    count: r.get(1)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        let conversations = db.query_row(
            "SELECT COUNT(DISTINCT conv_id) FROM messages
             WHERE role = 'user'
               AND (?1 IS NULL
                    OR date(created_at / 1000, 'unixepoch', 'localtime') >= date('now', 'localtime', ?1))",
            [since.as_deref()],
            |r| r.get(0),
        )?;
        let tokens = db.query_row(
            "SELECT COALESCE(SUM(COALESCE(tokens_in, 0) + COALESCE(cache_write, 0)
                                 + COALESCE(cache_read, 0) + COALESCE(tokens_out, 0)), 0)
             FROM messages
             WHERE role = 'agent'
               AND (?1 IS NULL
                    OR date(created_at / 1000, 'unixepoch', 'localtime') >= date('now', 'localtime', ?1))",
            [since.as_deref()],
            |r| r.get(0),
        )?;
        Ok(Activity {
            tokens,
            messages: days.iter().map(|d| d.count).sum(),
            days,
            conversations,
        })
    }

    /// Drops the message `from_id` and everything after it (regenerate, edit, "Voltar até
    /// aqui"). The agent's own session still holds the dropped turns. When the message right
    /// before the cut is a Claude reply with a known id and the cut message is recent (see
    /// `RESUME_WARM_MS`), the session stays and the next process resumes at that reply: the
    /// prefix is still cached, so the agent keeps its tools' output and reasoning for about the
    /// price of a cache read. Otherwise the session id is forgotten and the next prompt starts a
    /// fresh session instead of resuming one that disagrees with the history.
    /// Returns the snapshots no message points to anymore (see `orphaned`) and whether the
    /// session stays.
    pub fn truncate(&self, conv_id: &str, from_id: i64) -> rusqlite::Result<(Vec<String>, bool)> {
        let mut db = self.db();
        let tx = db.transaction()?;
        let point: Option<(String, i64)> = tx
            .query_row(
                "SELECT p.role, p.agent_uuid, f.created_at, c.agent_session
                 FROM messages f
                 JOIN conversations c ON c.id = f.conv_id
                 JOIN messages p ON p.id = (SELECT MAX(id) FROM messages
                                            WHERE conv_id = f.conv_id AND id < f.id)
                 WHERE f.conv_id = ?1 AND f.id = ?2",
                params![conv_id, from_id],
                |r| {
                    let (role, uuid, sent, session): (String, Option<String>, i64, Option<String>) =
                        (r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?);
                    let by = sent + RESUME_WARM_MS;
                    let usable = role == "agent" && now_ms() < by && session.is_some();
                    Ok(uuid.filter(|_| usable).map(|u| (u, by)))
                },
            )
            .optional()?
            .flatten();
        let snaps = snapshots_from(&tx, conv_id, from_id)?;
        tx.execute(
            "DELETE FROM messages WHERE conv_id = ?1 AND id >= ?2",
            params![conv_id, from_id],
        )?;
        let kept = point.is_some();
        if let Some((uuid, by)) = point {
            tx.execute(
                "UPDATE conversations SET resume_at = ?2, resume_by = ?3 WHERE id = ?1",
                params![conv_id, uuid, by],
            )?;
        } else {
            tx.execute(
                "UPDATE conversations SET agent_session = NULL, resume_at = NULL WHERE id = ?1",
                [conv_id],
            )?;
        }
        let gone = orphaned(&tx, snaps)?;
        tx.commit()?;
        Ok((gone, kept))
    }

    pub fn rename(&self, id: &str, title: &str) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET title = ?2 WHERE id = ?1",
            params![id, title],
        )?;
        Ok(())
    }

    pub fn set_pinned(&self, id: &str, on: bool) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET pinned = ?2 WHERE id = ?1",
            params![id, on],
        )?;
        Ok(())
    }

    pub fn set_archived(&self, id: &str, on: bool) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE conversations SET archived = ?2 WHERE id = ?1",
            params![id, on],
        )?;
        Ok(())
    }

    /// Returns the snapshots no message points to anymore (see `orphaned`).
    pub fn delete(&self, id: &str) -> rusqlite::Result<Vec<String>> {
        let mut db = self.db();
        let tx = db.transaction()?;
        let snaps = snapshots_from(&tx, id, i64::MIN)?;
        tx.execute("DELETE FROM conversations WHERE id = ?1", [id])?;
        let gone = orphaned(&tx, snaps)?;
        tx.commit()?;
        Ok(gone)
    }
}

fn snapshots_from(
    tx: &rusqlite::Transaction<'_>,
    conv_id: &str,
    from_id: i64,
) -> rusqlite::Result<Vec<String>> {
    tx.prepare(
        "SELECT DISTINCT snapshot FROM messages
         WHERE conv_id = ?1 AND id >= ?2 AND snapshot IS NOT NULL",
    )?
    .query_map(params![conv_id, from_id], |r| r.get(0))?
    .collect()
}

/// The snapshots of deleted messages whose git ref can go: a ref keeps every file of the
/// snapshot in the repository forever, untracked ones (a `.env`, a dump) included. Two turns in
/// the same second with no change make the same commit, so one still in use is kept.
fn orphaned(tx: &rusqlite::Transaction<'_>, snaps: Vec<String>) -> rusqlite::Result<Vec<String>> {
    let mut used = tx.prepare("SELECT EXISTS (SELECT 1 FROM messages WHERE snapshot = ?1)")?;
    let mut gone = Vec::new();
    for sha in snaps {
        if !used.query_row([&sha], |r| r.get::<_, bool>(0))? {
            gone.push(sha);
        }
    }
    Ok(gone)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct DayCount {
    /// Local calendar date, `YYYY-MM-DD`.
    pub date: String,
    pub count: i64,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Activity {
    /// Only days with at least one message; the UI fills the gaps.
    pub days: Vec<DayCount>,
    pub messages: i64,
    pub conversations: i64,
    /// Every token the agents reported in the range (input, cache and output).
    pub tokens: i64,
}

/// Tells the sidebar to reload its list.
pub fn changed(app: &AppHandle) {
    // Only fails if the window is gone, and then there is no sidebar to refresh.
    let _ = app.emit("conversations", ());
}

#[tauri::command]
pub fn conv_list(
    store: State<'_, Store>,
    query: Option<String>,
) -> Result<Vec<ConvSummary>, String> {
    store.list(query.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn activity(store: State<'_, Store>, range: String) -> Result<Activity, String> {
    let days = match range.as_str() {
        "7" => Some(7),
        "30" => Some(30),
        _ => None,
    };
    store.activity(days).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn conv_get(store: State<'_, Store>, id: String) -> Result<ConvDetail, String> {
    store
        .get(&id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "chat not found".to_owned())
}

#[tauri::command]
pub fn conv_rename(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    title: String,
) -> Result<(), String> {
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    // An empty title would make the row unclickable in the list; keep the old one.
    if title.is_empty() {
        return Ok(());
    }
    store.rename(&id, &title).map_err(|e| e.to_string())?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn conv_pin(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    on: bool,
) -> Result<(), String> {
    store.set_pinned(&id, on).map_err(|e| e.to_string())?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn conv_archive(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    on: bool,
) -> Result<(), String> {
    store.set_archived(&id, on).map_err(|e| e.to_string())?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn conv_delete(
    app: AppHandle,
    store: State<'_, Store>,
    chat: State<'_, crate::chat::Chat>,
    id: String,
) -> Result<(), String> {
    // A session running in the background must not keep writing into a row that is going away.
    chat.leave(&id).await;
    // Before the worktree goes: the terminal has it as its cwd, and Windows will not delete that.
    app.state::<crate::term::Terms>().close(&id);
    let code = store.code_of(&id);
    // Once the row is gone nothing can find the worktree again, so it goes first. A dirty one
    // stops the delete, with git's reason, instead of throwing work away. Its branch stays.
    if let Some((project, wt)) = code
        .as_ref()
        .and_then(|c| Some((c.project.clone(), c.worktree.clone()?)))
        .filter(|(_, wt)| Path::new(wt).exists() && !store.worktree_shared(&id, wt))
    {
        tokio::task::spawn_blocking(move || {
            crate::code::remove_blocking(Path::new(&project), Path::new(&wt))
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("The chat was not deleted. {e}"))?;
    }
    let gone = store.delete(&id).map_err(|e| e.to_string())?;
    crate::snapshot::forget(code, gone);
    changed(&app);
    Ok(())
}

fn export_markdown(d: &ConvDetail) -> String {
    let mut out = format!("# {}\n", d.conv.title);
    for m in &d.messages {
        let who = match m.role.as_str() {
            "user" => "You",
            "agent" => "Assistant",
            _ => "Error",
        };
        out.push_str(&format!("\n## {who}\n\n{}\n", m.content.trim_end()));
    }
    out
}

/// A file name Windows accepts: no reserved characters, no trailing dots or spaces.
fn safe_name(title: &str) -> String {
    let name: String = title
        .chars()
        .map(|c| {
            if "\\/:*?\"<>|".contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let name = name.trim().trim_end_matches('.').trim();
    if name.is_empty() {
        "conversa".into()
    } else {
        name.chars().take(80).collect()
    }
}

/// Writes `<title>.md` to the user's Downloads folder and returns the path. Done here rather
/// than with a browser download, whose behaviour differs between WebView2 and WebKitGTK.
#[tauri::command]
pub fn conv_export(store: State<'_, Store>, id: String) -> Result<String, String> {
    let detail = store
        .get(&id)
        .map_err(|e| e.to_string())?
        .ok_or("chat not found")?;
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .ok_or("Downloads folder not found")?;
    let dir = std::path::Path::new(&home).join("Downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let base = safe_name(&detail.conv.title);
    // Never overwrite an earlier export.
    let mut path = dir.join(format!("{base}.md"));
    for n in 2.. {
        if !path.exists() {
            break;
        }
        path = dir.join(format!("{base} ({n}).md"));
    }
    std::fs::write(&path, export_markdown(&detail)).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Store {
        Store::init(Connection::open_in_memory().unwrap()).unwrap()
    }

    #[test]
    fn create_list_search_rename_delete() {
        let s = mem();
        let a = s
            .create_conv("claude", Some("opus"), "Receita de bolo")
            .unwrap();
        s.add_message(&a, "user", "como faço 100% de cacau?", None)
            .unwrap();
        s.add_message(&a, "agent", "Use cacau em pó.", None)
            .unwrap();
        let b = s.create_conv("gemini", None, "Rust lifetimes").unwrap();
        s.add_message(&b, "user", "explique", None).unwrap();

        // Newest activity first.
        let all = s.list(None).unwrap();
        assert_eq!(all.iter().map(|c| &c.id).collect::<Vec<_>>(), [&b, &a]);

        // Title match, message match, and LIKE wildcards taken literally.
        assert_eq!(s.list(Some("lifetimes")).unwrap().len(), 1);
        assert_eq!(s.list(Some("CACAU em pó")).unwrap()[0].id, a);
        assert_eq!(s.list(Some("100%")).unwrap().len(), 1);

        // Flags round-trip and leave the order alone.
        s.set_pinned(&a, true).unwrap();
        s.set_archived(&b, true).unwrap();
        let all = s.list(None).unwrap();
        assert!(all[1].pinned && !all[1].archived);
        assert!(all[0].archived && !all[0].pinned);
        assert_eq!(s.list(Some("%")).unwrap().len(), 1);
        assert_eq!(s.list(Some("_")).unwrap().len(), 0);
        assert_eq!(s.list(Some("   ")).unwrap().len(), 2);

        s.set_agent_session(&a, "sess-1").unwrap();
        assert_eq!(s.agent_session(&a).as_deref(), Some("sess-1"));
        assert_eq!(s.agent_session(&b), None);

        let got = s.get(&a).unwrap().unwrap();
        assert_eq!(got.conv.model.as_deref(), Some("opus"));
        let roles: Vec<_> = got.messages.iter().map(|m| m.role.as_str()).collect();
        assert_eq!(roles, ["user", "agent"]);

        // Renaming keeps the order: it is not activity.
        s.rename(&a, "Bolo").unwrap();
        assert_eq!(s.get(&a).unwrap().unwrap().conv.title, "Bolo");
        assert_eq!(s.list(None).unwrap()[0].id, b);

        s.delete(&a).unwrap();
        assert!(s.get(&a).unwrap().is_none());
        assert_eq!(s.list(None).unwrap().len(), 1);
        // The cascade took the messages with it.
        let left: i64 = s
            .db()
            .query_row(
                "SELECT COUNT(*) FROM messages WHERE conv_id = ?1",
                [&a],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn usage_is_saved_and_summed() {
        let s = mem();
        let c = s.create_conv("claude", None, "t").unwrap();
        let u = |n| TurnUsage {
            tokens_in: n,
            cache_write: 10 * n,
            cache_read: 100 * n,
            tokens_out: 2 * n,
        };
        s.add_message(&c, "user", "oi", None).unwrap();
        s.add_message(&c, "agent", "a", Some(u(1))).unwrap();
        s.add_message(&c, "agent", "b", Some(u(2))).unwrap();
        // A turn that reported nothing stays empty instead of counting as zero.
        s.add_message(&c, "agent", "c", None).unwrap();
        let got = s.get(&c).unwrap().unwrap();
        let per: Vec<_> = got.messages.iter().map(|m| m.usage).collect();
        assert_eq!(per, [None, Some(u(1)), Some(u(2)), None]);
        assert_eq!(got.totals, Some(u(3)));

        let none = s.create_conv("gemini", None, "t").unwrap();
        s.add_message(&none, "agent", "x", None).unwrap();
        assert_eq!(s.get(&none).unwrap().unwrap().totals, None);
    }

    /// A database created before the usage columns existed upgrades in place.
    #[test]
    fn migration_adds_usage_columns() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute(
            "INSERT INTO conversations (id, agent, title, created_at, updated_at) VALUES ('c','claude','t',0,0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO messages (conv_id, role, content, created_at) VALUES ('c','agent','velho',0)",
            [],
        )
        .unwrap();
        let s = Store::init(conn).unwrap();
        assert_eq!(s.get("c").unwrap().unwrap().messages[0].usage, None);
        s.add_message("c", "agent", "novo", Some(TurnUsage::default()))
            .unwrap();
        assert!(s.get("c").unwrap().unwrap().messages[1].usage.is_some());
    }

    #[test]
    fn lighten_only_when_cold_big_and_mostly_not_text() {
        const H: i64 = CACHE_TTL_MS;
        // Cold, big, little text: tool output would be rewritten for nothing.
        assert!(should_lighten(150_000, H, 40_000));
        // Warm cache: resuming only reads it back.
        assert!(!should_lighten(150_000, H - 1, 40_000));
        // Small context: a cold resend is cheap.
        assert!(!should_lighten(COLD_MIN_TOKENS - 1, 2 * H, 0));
        // Mostly text: the transcript would cost about as much as the resume.
        assert!(!should_lighten(100_000, 2 * H, 200_000));
    }

    #[test]
    fn seed_stays_until_the_new_session_reports_its_id() {
        let s = mem();
        let a = s.create_conv("claude", None, "t").unwrap();
        assert!(!s.seed_of(&a));
        s.set_seed(&a, true).unwrap();
        assert!(
            s.seed_of(&a),
            "an agent that dies before its id keeps the seed"
        );
        s.set_agent_session(&a, "new").unwrap();
        assert!(!s.seed_of(&a));
    }

    #[test]
    fn branch_copies_up_to_the_next_question() {
        let s = mem();
        let a = s.create_conv("claude", Some("opus"), "Bolo").unwrap();
        s.add_message(&a, "user", "q1", None).unwrap();
        s.add_message(&a, "agent", "a1", None).unwrap();
        s.add_message(&a, "user", "q2", None).unwrap();
        s.add_message(&a, "agent", "a2", None).unwrap();
        let q2 = s.get(&a).unwrap().unwrap().messages[2].id;
        let b = s.branch(&a, Some(q2)).unwrap();
        let got = s.get(&b).unwrap().unwrap();
        assert_eq!(got.conv.agent, "claude");
        assert_eq!(got.conv.title, "Bolo (branch)");
        let texts: Vec<_> = got.messages.iter().map(|m| m.content.as_str()).collect();
        assert_eq!(texts, ["q1", "a1"]);
        assert!(s.handoff_of(&b));
        // The original is untouched, and no cut copies everything.
        assert_eq!(s.get(&a).unwrap().unwrap().messages.len(), 4);
        assert_eq!(
            s.get(&s.branch(&a, None).unwrap())
                .unwrap()
                .unwrap()
                .messages
                .len(),
            4
        );
    }

    #[test]
    fn handoff_copies_the_chat_for_another_agent() {
        let s = mem();
        let a = s.create_conv("claude", Some("opus"), "t").unwrap();
        s.set_code(&a, "/p", Some("/p/wt"), Some("b")).unwrap();
        s.add_message(&a, "user", "oi", None).unwrap();
        s.add_message(&a, "agent", "olá", None).unwrap();
        s.add_message(&a, "error", "limit", None).unwrap();
        s.set_agent_session(&a, "sess").unwrap();
        let b = s.handoff(&a, "codex").unwrap();
        let d = s.get(&b).unwrap().unwrap();
        assert_eq!((d.conv.agent.as_str(), d.conv.model), ("codex", None));
        assert_eq!(d.conv.worktree.as_deref(), Some("/p/wt"));
        let roles: Vec<_> = d.messages.iter().map(|m| m.role.as_str()).collect();
        assert_eq!(roles, ["user", "agent"]);
        assert_eq!(s.agent_session(&b), None);
        assert!(s.seed_of(&b) && s.handoff_of(&b));
        // An account switch before the first send keeps the handoff's kind.
        s.set_seed(&b, true).unwrap();
        assert!(s.handoff_of(&b));
        assert!(s.worktree_shared(&a, "/p/wt") && s.worktree_shared(&b, "/p/wt"));
        // The original is untouched.
        assert_eq!(s.agent_session(&a).as_deref(), Some("sess"));
        assert!(s.handoff("missing", "codex").is_err());
    }

    #[test]
    fn cold_context_reads_the_saved_report() {
        let s = mem();
        let a = s.create_conv("claude", None, "t").unwrap();
        s.add_message(&a, "user", "oi", None).unwrap();
        assert_eq!(s.cold_context(&a), None, "nothing reported yet");
        s.set_context(&a, 150_000).unwrap();
        assert_eq!(s.cold_context(&a), None, "just reported: cache warm");
        s.db()
            .execute(
                "UPDATE conversations SET context_at = context_at - ?2 WHERE id = ?1",
                params![a, CACHE_TTL_MS],
            )
            .unwrap();
        assert_eq!(s.cold_context(&a), Some(150_000));
    }

    #[test]
    fn truncate_drops_from_message_and_forgets_session() {
        let s = mem();
        let a = s.create_conv("claude", None, "t").unwrap();
        let b = s.create_conv("claude", None, "u").unwrap();
        for (c, role) in [
            (&a, "user"),
            (&a, "agent"),
            (&a, "user"),
            (&a, "agent"),
            (&b, "user"),
        ] {
            s.add_message(c, role, "x", None).unwrap();
        }
        s.set_agent_session(&a, "sess").unwrap();
        let ids: Vec<i64> = s
            .get(&a)
            .unwrap()
            .unwrap()
            .messages
            .iter()
            .map(|m| m.id)
            .collect();
        // Snapshots: the cut one goes, one a kept message still points to stays.
        s.set_snapshot(ids[0], "aaa").unwrap();
        s.set_snapshot(ids[2], "aaa").unwrap();
        s.set_snapshot(ids[3], "bbb").unwrap();
        // The reply before the cut has no Claude id: nothing to resume at.
        assert_eq!(
            s.truncate(&a, ids[2]).unwrap(),
            (vec!["bbb".to_owned()], false)
        );
        assert_eq!(s.get(&a).unwrap().unwrap().messages.len(), 2);
        assert_eq!(s.agent_session(&a), None);
        assert_eq!(s.delete(&a).unwrap(), ["aaa"]);
        // Other conversations are untouched, even with higher ids.
        assert_eq!(s.get(&b).unwrap().unwrap().messages.len(), 1);
    }

    #[test]
    fn truncate_resumes_at_a_recent_claude_reply() {
        let s = mem();
        let reply = |c: &str, uuid: &str| s.add_reply(c, "r", None, Some(uuid)).unwrap();
        let user = |c: &str| s.add_user_message(c, "q", &[], &[]).unwrap();

        let a = s.create_conv("claude", None, "t").unwrap();
        user(&a);
        reply(&a, "u1");
        let cut = user(&a);
        reply(&a, "u2");
        s.set_agent_session(&a, "sess").unwrap();
        assert_eq!(s.truncate(&a, cut).unwrap(), (vec![], true));
        assert_eq!(s.resume_at(&a).as_deref(), Some("u1"));
        assert_eq!(s.agent_session(&a).as_deref(), Some("sess"));
        // Not expired yet: kept.
        assert!(!s.expire_resume(&a).unwrap());
        assert_eq!(s.resume_at(&a).as_deref(), Some("u1"));
        // Sent too late: the cut message's cache entry is gone, and the session with it.
        s.db()
            .execute(
                "UPDATE conversations SET resume_by = resume_by - ?2 WHERE id = ?1",
                params![a, RESUME_WARM_MS],
            )
            .unwrap();
        assert!(s.expire_resume(&a).unwrap());
        assert_eq!((s.agent_session(&a), s.resume_at(&a)), (None, None));
        // Any other way of dropping the session drops the point with it.
        s.set_agent_session(&a, "sess").unwrap();
        s.db()
            .execute(
                "UPDATE conversations SET resume_at = 'u1' WHERE id = ?1",
                [&a],
            )
            .unwrap();
        s.clear_agent_session(&a).unwrap();
        assert_eq!(s.resume_at(&a), None);

        // Sent too long ago: its cache entry has expired, so the session goes.
        let b = s.create_conv("claude", None, "t").unwrap();
        user(&b);
        reply(&b, "u1");
        let cut = user(&b);
        s.set_agent_session(&b, "sess").unwrap();
        s.db()
            .execute(
                "UPDATE messages SET created_at = created_at - ?2 WHERE id = ?1",
                params![cut, RESUME_WARM_MS],
            )
            .unwrap();
        assert_eq!(s.truncate(&b, cut).unwrap(), (vec![], false));
        assert_eq!((s.agent_session(&b), s.resume_at(&b)), (None, None));

        // The turn before the cut ended in an error: the session may hold more than the history.
        let c = s.create_conv("claude", None, "t").unwrap();
        user(&c);
        reply(&c, "u1");
        s.add_message(&c, "error", "boom", None).unwrap();
        let cut = user(&c);
        s.set_agent_session(&c, "sess").unwrap();
        assert_eq!(s.truncate(&c, cut).unwrap(), (vec![], false));
    }

    #[test]
    fn cache_is_warm_only_shortly_after_the_last_turn() {
        let s = mem();
        let c = s.create_conv("claude", None, "t").unwrap();
        assert!(!s.cache_warm(&c));
        s.set_context(&c, 90_000).unwrap();
        assert!(s.cache_warm(&c));
        s.db()
            .execute(
                "UPDATE conversations SET context_at = context_at - ?2 WHERE id = ?1",
                params![c, RESUME_WARM_MS],
            )
            .unwrap();
        assert!(!s.cache_warm(&c));
    }

    #[test]
    fn titles_cut_on_word_boundary() {
        assert_eq!(make_title("  oi \n  mundo "), "oi mundo");
        let long = "palavra ".repeat(20);
        let t = make_title(&long);
        assert!(t.chars().count() <= TITLE_MAX);
        assert!(t.ends_with("palavra…"));
        // One huge word has no boundary to use.
        let t = make_title(&"x".repeat(100));
        assert_eq!(t.chars().count(), TITLE_MAX);
    }

    #[test]
    fn export_and_file_names() {
        assert_eq!(safe_name(" a/b:c? . "), "a_b_c_");
        assert_eq!(safe_name("..."), "conversa");
        let s = mem();
        let a = s.create_conv("claude", None, "Oi").unwrap();
        s.add_message(&a, "user", "ola", None).unwrap();
        s.add_message(&a, "agent", "mundo\n", None).unwrap();
        let md = export_markdown(&s.get(&a).unwrap().unwrap());
        assert_eq!(md, "# Oi\n\n## You\n\nola\n\n## Assistant\n\nmundo\n");
    }

    #[test]
    fn skills_roundtrip_and_are_listed_once_used() {
        let s = mem();
        let a = s.create_conv("claude", None, "t").unwrap();
        assert!(s.skills_used(&a).is_empty());
        s.add_user_message(&a, "oi", &[], &["caveman".to_owned()])
            .unwrap();
        s.add_user_message(&a, "de novo", &[], &[]).unwrap();
        assert_eq!(s.skills_used(&a), ["caveman"]);
        let got = s.get(&a).unwrap().unwrap();
        assert_eq!(got.messages[0].skills, ["caveman"]);
        assert!(got.messages[1].skills.is_empty());
    }

    #[test]
    fn attachments_roundtrip_without_bytes() {
        let s = mem();
        let a = s.create_conv("claude", None, "t").unwrap();
        let meta = AttachmentMeta {
            name: "a.png".into(),
            mime: "image/png".into(),
            size: 12,
        };
        s.add_user_message(&a, "oi", std::slice::from_ref(&meta), &[])
            .unwrap();
        s.add_message(
            &a,
            "agent",
            "ok",
            Some(TurnUsage {
                tokens_in: 1,
                cache_write: 2,
                cache_read: 3,
                tokens_out: 4,
            }),
        )
        .unwrap();
        let got = s.get(&a).unwrap().unwrap();
        assert_eq!(got.messages[0].attachments, [meta]);
        assert!(got.messages[1].attachments.is_empty());
        assert_eq!(s.activity(None).unwrap().tokens, 10);
    }

    #[test]
    fn ids_are_unique() {
        assert_ne!(new_id(), new_id());
    }

    #[test]
    fn activity_counts_user_messages_per_local_day() {
        let s = mem();
        let a = s.create_conv("claude", None, "a").unwrap();
        let b = s.create_conv("codex", None, "b").unwrap();
        s.add_message(&a, "user", "um", None).unwrap();
        s.add_message(&a, "agent", "resposta", None).unwrap();
        s.add_message(&a, "user", "dois", None).unwrap();
        s.add_message(&b, "user", "tres", None).unwrap();
        // 40 days old, so only the "all" range sees it.
        let old = s.create_conv("grok", None, "old").unwrap();
        s.add_message(&old, "user", "antiga", None).unwrap();
        s.db()
            .execute(
                "UPDATE messages SET created_at = created_at - 40 * 86400000 WHERE content = 'antiga'",
                [],
            )
            .unwrap();

        let today: String = s
            .db()
            .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            s.activity(Some(7)).unwrap(),
            Activity {
                days: vec![DayCount {
                    date: today,
                    count: 3
                }],
                messages: 3,
                conversations: 2,
                tokens: 0,
            }
        );
        assert_eq!(s.activity(Some(30)).unwrap().messages, 3);
        let all = s.activity(None).unwrap();
        assert_eq!((all.messages, all.conversations, all.days.len()), (4, 3, 2));
    }
}
