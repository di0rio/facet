//! Several logins per agent. Facet never touches a token: an extra account is only a separate
//! home folder for the agent's own CLI (an env var, or a flag for Antigravity), and the CLI
//! logs in and keeps its credentials inside it. The "principal" account is the CLI's default
//! home, started with no env and no flag.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

/// The id of the CLI's own default home.
pub const MAIN: &str = "main";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Stored {
    pub id: String,
    pub agent: String,
    pub label: String,
    pub dir: PathBuf,
}

#[derive(Serialize, Deserialize, Default)]
struct Data {
    accounts: Vec<Stored>,
    /// Agent -> id of the account new conversations use.
    active: BTreeMap<String, String>,
}

pub struct Accounts {
    file: PathBuf,
    /// Extra accounts live in `<root>/<agent>/<id>`.
    root: PathBuf,
    data: Mutex<Data>,
}

/// What the UI lists.
#[derive(Serialize)]
pub struct AccountView {
    pub id: String,
    pub agent: String,
    pub label: String,
    pub principal: bool,
    pub active: bool,
}

/// Environment that points the agent's CLI at `dir` (`None` is its default home).
pub fn env(agent: &str, dir: Option<&Path>) -> Vec<(&'static str, String)> {
    let Some(dir) = dir else {
        return Vec::new();
    };
    let var = match agent {
        "claude" => "CLAUDE_CONFIG_DIR",
        "codex" => "CODEX_HOME",
        "grok" => "GROK_HOME",
        _ => return Vec::new(),
    };
    vec![(var, dir.to_string_lossy().into_owned())]
}

/// Antigravity ties its login to `--app-data-dir`; the other agents use the environment.
pub fn args(agent: &str, dir: Option<&Path>) -> Vec<String> {
    match (agent, dir) {
        ("gemini", Some(d)) => vec!["--app-data-dir".into(), d.to_string_lossy().into_owned()],
        _ => Vec::new(),
    }
}

/// The CLI's own credential file inside a home, when it keeps one (Antigravity uses the OS
/// keyring, so it is probed instead).
pub fn credential(agent: &str, dir: Option<&Path>) -> Option<PathBuf> {
    let (default, file) = match agent {
        "claude" => (".claude", ".credentials.json"),
        "codex" => (".codex", "auth.json"),
        "grok" => (".grok", "auth.json"),
        _ => return None,
    };
    let home = match dir {
        Some(d) => d.to_path_buf(),
        None => crate::agents::home()?.join(default),
    };
    Some(home.join(file))
}

fn valid_agent(agent: &str) -> bool {
    ["claude", "codex", "gemini", "grok"].contains(&agent)
}

impl Accounts {
    pub fn open(app_data: &Path) -> Self {
        let file = app_data.join("accounts.json");
        let data = std::fs::read_to_string(&file)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        Self {
            file,
            root: app_data.join("accounts"),
            data: Mutex::new(data),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Data> {
        self.data.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn save(&self, data: &Data) -> Result<(), String> {
        let text = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
        std::fs::write(&self.file, text).map_err(|e| e.to_string())
    }

    /// The account id new conversations of `agent` use.
    pub fn active(&self, agent: &str) -> String {
        let d = self.lock();
        d.active
            .get(agent)
            .filter(|id| d.accounts.iter().any(|a| &a.id == *id))
            .cloned()
            .unwrap_or_else(|| MAIN.to_owned())
    }

    /// The home folder of account `id` (`None` id means the active one). `None` is the CLI's
    /// default home. A removed account falls back to the default instead of failing.
    pub fn dir(&self, agent: &str, id: Option<&str>) -> Option<PathBuf> {
        let id = id.map_or_else(|| self.active(agent), str::to_owned);
        self.lock()
            .accounts
            .iter()
            .find(|a| a.agent == agent && a.id == id)
            .map(|a| a.dir.clone())
    }

    pub fn list(&self, agent: &str) -> Vec<AccountView> {
        let active = self.active(agent);
        let d = self.lock();
        let main = AccountView {
            id: MAIN.into(),
            agent: agent.into(),
            label: "Conta principal".into(),
            principal: true,
            active: active == MAIN,
        };
        std::iter::once(main)
            .chain(
                d.accounts
                    .iter()
                    .filter(|a| a.agent == agent)
                    .map(|a| AccountView {
                        id: a.id.clone(),
                        agent: a.agent.clone(),
                        label: a.label.clone(),
                        principal: false,
                        active: a.id == active,
                    }),
            )
            .collect()
    }

    fn add(&self, agent: &str, label: &str) -> Result<String, String> {
        if !valid_agent(agent) {
            return Err(format!("agente desconhecido: {agent}"));
        }
        let label = label.trim();
        if label.is_empty() {
            return Err("dê um nome à conta".into());
        }
        let id = format!(
            "{:x}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_millis())
        );
        let dir = self.root.join(agent).join(&id);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut d = self.lock();
        d.accounts.push(Stored {
            id: id.clone(),
            agent: agent.into(),
            label: label.chars().take(40).collect(),
            dir,
        });
        self.save(&d)?;
        Ok(id)
    }

    fn rename(&self, id: &str, label: &str) -> Result<(), String> {
        let label = label.trim();
        if label.is_empty() {
            return Err("dê um nome à conta".into());
        }
        let mut d = self.lock();
        let a = d
            .accounts
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or("a conta principal não pode ser renomeada")?;
        a.label = label.chars().take(40).collect();
        self.save(&d)
    }

    fn set_active(&self, agent: &str, id: &str) -> Result<(), String> {
        let mut d = self.lock();
        if id != MAIN && !d.accounts.iter().any(|a| a.agent == agent && a.id == id) {
            return Err("essa conta não existe mais".into());
        }
        d.active.insert(agent.into(), id.into());
        self.save(&d)
    }

    /// Forgets the account and deletes its folder, which only ever lives under Facet's own.
    fn remove(&self, id: &str) -> Result<(), String> {
        let mut d = self.lock();
        let i = d
            .accounts
            .iter()
            .position(|a| a.id == id)
            .ok_or("a conta principal não pode ser removida")?;
        let gone = d.accounts.remove(i);
        d.active.retain(|_, v| v != id);
        self.save(&d)?;
        if gone.dir.starts_with(&self.root) {
            std::fs::remove_dir_all(&gone.dir).ok();
        }
        Ok(())
    }
}

/// Tells the UI the list or the active account changed.
fn changed(app: &AppHandle) {
    let _ = app.emit("accounts", ());
}

#[tauri::command]
pub fn accounts_list(accounts: State<'_, Accounts>, agent: String) -> Vec<AccountView> {
    accounts.list(&agent)
}

#[tauri::command]
pub fn account_add(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    agent: String,
    label: String,
) -> Result<String, String> {
    let id = accounts.add(&agent, &label)?;
    changed(&app);
    Ok(id)
}

#[tauri::command]
pub fn account_rename(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    id: String,
    label: String,
) -> Result<(), String> {
    accounts.rename(&id, &label)?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn account_use(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    agent: String,
    id: String,
) -> Result<(), String> {
    accounts.set_active(&agent, &id)?;
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn account_remove(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    id: String,
) -> Result<(), String> {
    accounts.remove(&id)?;
    changed(&app);
    Ok(())
}

/// "email (plan)" from `claude auth status --json`, which prints no token.
fn parse_claude_status(json: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    if v["loggedIn"] != true {
        return None;
    }
    let email = v["email"].as_str()?;
    Some(match v["subscriptionType"].as_str() {
        Some(plan) => format!("{email} ({plan})"),
        None => email.to_owned(),
    })
}

/// Who is logged in, when the CLI says so without exposing a credential. Only Claude does
/// (checked); the others give just the account's label.
#[tauri::command]
pub async fn account_hint(
    app: AppHandle,
    agent: String,
    account: Option<String>,
) -> Option<String> {
    use tauri::Manager;
    if agent != "claude" {
        return None;
    }
    let home = app.state::<Accounts>().dir(&agent, account.as_deref());
    let argv = crate::acp::argv(&["claude"]);
    let mut cmd = tokio::process::Command::new(&argv[0]);
    cmd.args(&argv[1..])
        .args(["auth", "status"])
        .envs(env("claude", home.as_deref()))
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(crate::claude::CREATE_NO_WINDOW);
    let out = tokio::time::timeout(std::time::Duration::from_secs(15), cmd.output())
        .await
        .ok()?
        .ok()?;
    parse_claude_status(&String::from_utf8_lossy(&out.stdout))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("facet-acc-{name}-{}", std::process::id()));
        std::fs::remove_dir_all(&d).ok();
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn each_agent_points_its_cli_at_the_account_dir() {
        let d = Path::new("/a/b");
        assert_eq!(
            env("claude", Some(d)),
            [("CLAUDE_CONFIG_DIR", "/a/b".to_owned())]
        );
        assert_eq!(env("codex", Some(d)), [("CODEX_HOME", "/a/b".to_owned())]);
        assert_eq!(env("grok", Some(d)), [("GROK_HOME", "/a/b".to_owned())]);
        assert!(env("gemini", Some(d)).is_empty());
        assert_eq!(args("gemini", Some(d)), ["--app-data-dir", "/a/b"]);
        assert!(args("codex", Some(d)).is_empty());
    }

    #[test]
    fn claude_status_gives_email_and_plan_only_when_logged_in() {
        let on = r#"{"loggedIn":true,"email":"a@b.c","subscriptionType":"pro","orgId":"x"}"#;
        assert_eq!(parse_claude_status(on).as_deref(), Some("a@b.c (pro)"));
        assert_eq!(parse_claude_status(r#"{"loggedIn":false}"#), None);
        assert_eq!(parse_claude_status("not json"), None);
    }

    #[test]
    fn the_principal_account_adds_nothing() {
        for a in ["claude", "codex", "grok", "gemini"] {
            assert!(env(a, None).is_empty());
            assert!(args(a, None).is_empty());
        }
    }

    #[test]
    fn credential_lives_inside_the_account_dir() {
        let d = Path::new("/a/b");
        assert_eq!(credential("codex", Some(d)), Some(d.join("auth.json")));
        assert_eq!(
            credential("claude", Some(d)),
            Some(d.join(".credentials.json"))
        );
        assert_eq!(credential("gemini", Some(d)), None);
    }

    #[test]
    fn add_use_persist_and_remove() {
        let root = tmp("store");
        let a = Accounts::open(&root);
        assert_eq!(a.active("codex"), MAIN);
        assert_eq!(a.dir("codex", None), None);
        let id = a.add("codex", "Trabalho").unwrap();
        let dir = a.dir("codex", Some(&id)).unwrap();
        assert!(dir.is_dir() && dir.starts_with(root.join("accounts").join("codex")));
        a.set_active("codex", &id).unwrap();
        // A new run reads the same file.
        let b = Accounts::open(&root);
        assert_eq!(b.active("codex"), id);
        assert_eq!(b.dir("codex", None), Some(dir.clone()));
        assert_eq!(b.list("codex").len(), 2);
        assert!(b.list("claude").len() == 1);
        assert!(b.remove(MAIN).is_err());
        b.remove(&id).unwrap();
        assert!(!dir.exists());
        assert_eq!(b.active("codex"), MAIN);
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rejects_empty_labels_and_unknown_agents() {
        let root = tmp("bad");
        let a = Accounts::open(&root);
        assert!(a.add("codex", "  ").is_err());
        assert!(a.add("nope", "x").is_err());
        std::fs::remove_dir_all(&root).ok();
    }
}
