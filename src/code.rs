//! Código mode: the project folder, the optional git worktree, and the broker that turns an
//! agent's permission request into a question for the user. Chat mode never touches this.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use crate::chat::Chat;
use crate::store::{self, Store};

// ---------- Permissions

/// One button on the permission card. `kind` is ACP's: `allow_once`, `allow_always`,
/// `reject_once` or `reject_always`; the UI words the label from it.
#[derive(Clone, Serialize, Debug, PartialEq)]
pub struct PermOption {
    pub id: String,
    pub name: String,
    pub kind: String,
}

#[derive(Clone, Serialize, Debug, PartialEq)]
pub struct DiffView {
    pub path: String,
    /// `None` for a new file.
    pub old: Option<String>,
    pub new: String,
}

/// What the user is asked. `tool` is the tool's category (`edit`, `execute`, `read`...).
#[derive(Clone, Serialize, Debug, PartialEq)]
pub struct Prompt {
    pub title: String,
    pub tool: String,
    /// The command, when the tool runs one.
    pub detail: Option<String>,
    pub diff: Option<DiffView>,
    pub options: Vec<PermOption>,
}

/// Questions waiting for the user. The answer is the chosen option's id, or `None` for
/// "cancelled" (a stop, or the conversation was left): the asker maps that to its protocol's
/// refusal. Each question remembers its conversation, since several can be asking at once.
/// The conversation asking, where its answer goes, and the question, so a view that opens the
/// conversation later can show it again.
type Asker = (String, oneshot::Sender<Option<String>>, Option<Prompt>);

#[derive(Default)]
pub struct Permissions {
    pending: Mutex<HashMap<String, Asker>>,
    next: AtomicU64,
}

impl Permissions {
    pub fn register(&self, owner: &str) -> (String, oneshot::Receiver<Option<String>>) {
        let id = format!("perm-{}", self.next.fetch_add(1, Ordering::Relaxed));
        let (tx, rx) = oneshot::channel();
        self.pending
            .lock()
            .expect("permissions lock")
            .insert(id.clone(), (owner.to_owned(), tx, None));
        (id, rx)
    }

    pub fn set_prompt(&self, id: &str, prompt: Prompt) {
        if let Some(a) = self.pending.lock().expect("permissions lock").get_mut(id) {
            a.2 = Some(prompt);
        }
    }

    /// The questions conversation `owner` is still waiting on, oldest first.
    pub fn waiting(&self, owner: &str) -> Vec<(String, Prompt)> {
        let mut v: Vec<(String, Prompt)> = self
            .pending
            .lock()
            .expect("permissions lock")
            .iter()
            .filter(|(_, (o, _, p))| o == owner && p.is_some())
            .filter_map(|(id, (_, _, p))| Some((id.clone(), p.clone()?)))
            .collect();
        // Ids are `perm-<n>`: by number, so perm-10 comes after perm-9.
        v.sort_by_key(|(id, _)| id.trim_start_matches("perm-").parse::<u64>().unwrap_or(0));
        v
    }

    /// `false` when the question is gone already (answered twice, or cleared).
    pub fn answer(&self, id: &str, choice: Option<String>) -> bool {
        let entry = self.pending.lock().expect("permissions lock").remove(id);
        entry.is_some_and(|(_, tx, _)| tx.send(choice).is_ok())
    }

    /// Dropping the senders wakes the conversation's askers with "cancelled".
    pub fn clear_for(&self, owner: &str) {
        self.pending
            .lock()
            .expect("permissions lock")
            .retain(|_, (o, _, _)| o != owner);
    }
}

#[tauri::command]
pub fn permission_answer(perms: State<'_, Permissions>, id: String, option: Option<String>) {
    perms.answer(&id, option);
}

// ---------- Project and worktree

#[derive(Serialize)]
pub struct ProjectInfo {
    pub path: String,
    pub name: String,
    /// Whether a worktree can be made from it.
    pub git: bool,
}

/// Runs git in `dir`. The error is git's own message, so the user sees the real reason.
fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(dir).args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("could not run git ({e}). Is it installed and on PATH?"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_owned())
    }
}

fn project_info_of(path: &Path) -> Result<ProjectInfo, String> {
    if !path.is_dir() {
        return Err(format!("the folder {} does not exist", path.display()));
    }
    let name = path.file_name().map_or_else(
        || path.display().to_string(),
        |n| n.to_string_lossy().into_owned(),
    );
    Ok(ProjectInfo {
        path: path.display().to_string(),
        name,
        git: git(path, &["rev-parse", "--show-toplevel"]).is_ok(),
    })
}

#[tauri::command]
pub async fn project_info(path: String) -> Result<ProjectInfo, String> {
    tokio::task::spawn_blocking(move || project_info_of(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

/// The native folder picker. `None` when the user cancels.
#[tauri::command]
pub async fn project_pick(app: AppHandle) -> Result<Option<ProjectInfo>, String> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("Choose the project folder")
        .pick_folder(move |p| {
            let _ = tx.send(p);
        });
    let Some(picked) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    tokio::task::spawn_blocking(move || project_info_of(&path))
        .await
        .map_err(|e| e.to_string())?
        .map(Some)
}

/// Where the worktree of repo `root` goes and what its branch is called: next to the repo,
/// never inside it (git would then see the worktree as untracked files of the repo).
pub fn worktree_plan(root: &Path, short: &str) -> Option<(PathBuf, String)> {
    let name = root.file_name()?.to_string_lossy();
    let dir = root.parent()?.join(format!("{name}-facet-{short}"));
    Some((dir, format!("facet/{short}")))
}

/// What the first message of a Código conversation needs: the folder and, optionally, a
/// worktree to run in.
#[derive(Deserialize)]
pub struct CodeStart {
    pub project: String,
    pub worktree: bool,
}

pub struct Prepared {
    pub project: String,
    pub worktree: Option<String>,
    pub branch: Option<String>,
}

fn prepare_blocking(start: &CodeStart) -> Result<Prepared, String> {
    let project = Path::new(&start.project);
    project_info_of(project)?;
    if !start.worktree {
        return Ok(Prepared {
            project: start.project.clone(),
            worktree: None,
            branch: None,
        });
    }
    // git prints forward slashes; going through components gives Windows its own separators.
    let root: PathBuf = PathBuf::from(
        git(project, &["rev-parse", "--show-toplevel"])
            .map_err(|_| "this folder is not a git repository; turn off the worktree".to_owned())?,
    )
    .components()
    .collect();
    let (dir, branch) = worktree_plan(&root, &store::short_id())
        .ok_or_else(|| "could not build the worktree path".to_owned())?;
    git(
        &root,
        &["worktree", "add", &dir.to_string_lossy(), "-b", &branch],
    )
    .map_err(|e| format!("could not create the worktree: {e}"))?;
    Ok(Prepared {
        project: start.project.clone(),
        worktree: Some(dir.display().to_string()),
        branch: Some(branch),
    })
}

pub async fn prepare(start: CodeStart) -> Result<Prepared, String> {
    tokio::task::spawn_blocking(move || prepare_blocking(&start))
        .await
        .map_err(|e| e.to_string())?
}

pub fn remove_blocking(project: &Path, worktree: &Path) -> Result<(), String> {
    if !worktree.exists() {
        // Deleted by hand: only git's own record is left.
        return git(project, &["worktree", "prune"]).map(drop);
    }
    // `worktree remove` refuses a dirty tree too, but this says what to do about it.
    if !git(worktree, &["status", "--porcelain"])?.is_empty() {
        return Err(
            "The worktree has uncommitted changes. Commit or discard them and try again."
                .to_owned(),
        );
    }
    git(
        project,
        &["worktree", "remove", &worktree.to_string_lossy()],
    )
    .map(drop)
    .map_err(|e| format!("could not remove the worktree: {e}"))
}

/// Removes the conversation's worktree. The branch stays, so the work is not lost.
#[tauri::command]
pub async fn worktree_remove(
    app: AppHandle,
    chat: State<'_, Chat>,
    store: State<'_, Store>,
    id: String,
) -> Result<(), String> {
    let info = store
        .code_of(&id)
        .and_then(|c| c.worktree.map(|w| (c.project, w)))
        .ok_or_else(|| "this chat has no worktree".to_owned())?;
    // The agent's process has the folder as its cwd, and Windows will not delete that. Nor
    // the terminal's.
    chat.leave(&id).await;
    app.state::<crate::term::Terms>().close(&id);
    tokio::task::spawn_blocking(move || remove_blocking(Path::new(&info.0), Path::new(&info.1)))
        .await
        .map_err(|e| e.to_string())??;
    store.clear_worktree(&id).map_err(|e| e.to_string())?;
    store::changed(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worktree_sits_next_to_the_repo() {
        let (dir, branch) = worktree_plan(Path::new("/home/ana/code/facet"), "ab12cd34").unwrap();
        assert_eq!(dir, Path::new("/home/ana/code/facet-facet-ab12cd34"));
        assert_eq!(branch, "facet/ab12cd34");
        // A repo at the filesystem root has no sibling to put it in.
        assert!(worktree_plan(Path::new("/"), "x").is_none());
    }

    #[test]
    fn answers_reach_the_asker_once() {
        let p = Permissions::default();
        let (id, mut rx) = p.register("c");
        assert!(p.answer(&id, Some("allow".into())));
        assert_eq!(rx.try_recv().unwrap(), Some("allow".to_owned()));
        assert!(!p.answer(&id, None), "already answered");
        assert!(!p.answer("nope", None));
    }

    #[test]
    fn waiting_lists_open_questions_of_one_chat_in_order() {
        let p = Permissions::default();
        let prompt = |t: &str| Prompt {
            title: t.into(),
            tool: "edit".into(),
            detail: None,
            diff: None,
            options: Vec::new(),
        };
        let ids: Vec<String> = (0..11).map(|_| p.register("c").0).collect();
        for (i, id) in ids.iter().enumerate() {
            p.set_prompt(id, prompt(&format!("q{i}")));
        }
        let (other, _r) = p.register("d");
        p.set_prompt(&other, prompt("other"));
        p.answer(&ids[0], None);
        let titles: Vec<String> = p.waiting("c").into_iter().map(|(_, q)| q.title).collect();
        // perm-10 after perm-9, the answered one gone, the other chat's not listed.
        assert_eq!(titles.first().map(String::as_str), Some("q1"));
        assert_eq!(titles.last().map(String::as_str), Some("q10"));
        assert_eq!(titles.len(), 10);
    }

    #[test]
    fn clearing_cancels_only_that_conversations_askers() {
        let p = Permissions::default();
        let (_, mut a) = p.register("one");
        let (_, mut b) = p.register("one");
        let (other, mut c) = p.register("two");
        p.clear_for("one");
        assert!(a.try_recv().is_err());
        assert!(b.try_recv().is_err());
        // The other conversation's question is still open and still answerable.
        assert!(p.answer(&other, Some("allow".into())));
        assert_eq!(c.try_recv().unwrap(), Some("allow".to_owned()));
        // Ids never repeat, or a late answer could land on the wrong question.
        let (id1, _r1) = p.register("one");
        let (id2, _r2) = p.register("one");
        assert_ne!(id1, id2);
    }
}
