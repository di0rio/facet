//! Claude's model list with real names ("Opus 5.5", not just "opus"), read from the catalog that
//! Claude Code caches in its config folder (`cache/model-catalog/*-cc.json`, the same data its
//! own /model picker shows). The CLI has no command that lists models or resolves an alias
//! without sending a prompt, and a prompt would spend the user's plan. The file is internal to
//! Claude Code: when it is missing or its shape changes, `None` goes back and the UI keeps the
//! bare aliases. Nothing here is guessed.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Debug, PartialEq)]
pub struct CatalogModel {
    /// Full id, also accepted by `--model` (`claude-opus-5-5`).
    pub id: String,
    /// Display name with the version (`Opus 5.5`).
    pub name: String,
    pub description: Option<String>,
    /// The current lineup (`true`) or an older version (`false`).
    pub main: bool,
    /// Context window in tokens.
    pub context: Option<u64>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ClaudeCatalog {
    pub models: Vec<CatalogModel>,
    /// `--model` alias -> full id it points at for this account (`fable` -> `claude-fable-5-2`).
    pub aliases: Vec<(String, String)>,
    /// What runs with no `--model`: the account's own choice in Claude Code, else its default.
    pub default: Option<String>,
}

/// Claude Code's config folder for an account: the account's own, else `CLAUDE_CONFIG_DIR`, else
/// `~/.claude`.
pub(crate) fn config_dir(home: Option<&Path>) -> Option<PathBuf> {
    home.map(Path::to_path_buf)
        .or_else(|| std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from))
        .or_else(|| crate::agents::home().map(|h| h.join(".claude")))
}

/// The newest `*-cc.json` (the CLI's catalog; `-ccd` is the desktop app's, `.badges` a subset).
fn newest_catalog(dir: &Path) -> Option<PathBuf> {
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().ends_with("-cc.json"))
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .max_by_key(|(t, _)| *t)
        .map(|(_, p)| p)
}

fn parse(text: &str) -> Option<ClaudeCatalog> {
    let root: Value = serde_json::from_str(text).ok()?;
    let catalog = &root["catalog"];
    let config = &catalog["config"];
    let models: Vec<CatalogModel> = config["models"]
        .as_array()?
        .iter()
        .filter_map(|m| {
            Some(CatalogModel {
                id: m["id"].as_str()?.to_owned(),
                name: m["name"].as_str()?.to_owned(),
                description: m["description"].as_str().map(str::to_owned),
                main: m["section"].as_str() == Some("main"),
                context: m["runtime"]["max_input_tokens"].as_u64(),
            })
        })
        .collect();
    if models.is_empty() {
        return None;
    }
    let aliases = config["provider_alias_targets"]
        .as_object()
        .map(|o| {
            o.iter()
                .filter_map(|(alias, t)| Some((alias.clone(), t["default"].as_str()?.to_owned())))
                .collect()
        })
        .unwrap_or_default();
    Some(ClaudeCatalog {
        models,
        aliases,
        default: catalog["state"]["model"].as_str().map(str::to_owned),
    })
}

#[tauri::command]
pub async fn claude_catalog(
    accounts: tauri::State<'_, crate::accounts::Accounts>,
    account: Option<String>,
) -> Result<Option<ClaudeCatalog>, ()> {
    let home = accounts.dir("claude", account.as_deref());
    let Some(dir) = config_dir(home.as_deref()) else {
        return Ok(None);
    };
    let found = tauri::async_runtime::spawn_blocking(move || {
        let file = newest_catalog(&dir.join("cache").join("model-catalog"))?;
        parse(&std::fs::read_to_string(file).ok()?)
    })
    .await
    .ok()
    .flatten();
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Trimmed from a real catalog file.
    const CATALOG: &str = r#"{"version":2,"catalog":{"surface":"cc","config":{"id":"cc","models":[
        {"id":"claude-opus-5-5","name":"Opus 5.5","short_name":"Opus","description":"For complex work and everyday tasks","section":"main","runtime":{"max_input_tokens":1000000}},
        {"id":"claude-fable-5-2","name":"Fable 5.2","description":"For your toughest challenges","section":"main","runtime":{"max_input_tokens":1000000}},
        {"id":"claude-opus-4-8","name":"Opus 4.8","section":"overflow","runtime":{}},
        {"name":"no id, skipped"}],
        "provider_alias_targets":{"fable":{"default":"claude-fable-5-2","per_provider":{"gateway":"claude-fable-5"}},"opus":{"default":"claude-opus-5-5"}}},
        "state":{"id":"cc","model":"claude-opus-5-5","selection_source":"user_setting"}}}"#;

    #[test]
    fn reads_names_aliases_and_default() {
        let c = parse(CATALOG).unwrap();
        assert_eq!(c.models.len(), 3);
        assert_eq!(c.models[0].name, "Opus 5.5");
        assert!(c.models[0].main && !c.models[2].main);
        assert_eq!(c.models[2].context, None);
        assert!(
            c.aliases
                .contains(&("fable".into(), "claude-fable-5-2".into()))
        );
        assert_eq!(c.default.as_deref(), Some("claude-opus-5-5"));
    }

    #[test]
    fn unknown_shape_is_none() {
        assert_eq!(parse(r#"{"catalog":{}}"#), None);
        assert_eq!(parse("not json"), None);
    }
}
