mod accounts;
mod acp;
mod agents;
mod attach;
mod catalog;
mod chat;
mod claude;
mod clip;
mod code;
mod lean;
mod rtk;
mod setup;
mod skills;
mod snapshot;
mod store;
mod term;
mod tree;
mod usage;
mod workspace;

use tauri::Manager;

/// The UI skips update checks while the pubkey is still the placeholder (see docs/RELEASE.md).
#[tauri::command]
fn updater_configured(app: tauri::AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .is_some_and(|k| !k.is_empty() && k != "REPLACE_WITH_PUBLIC_KEY")
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(store::Store::open(&dir.join("facet.db"))?);
            app.manage(accounts::Accounts::open(&dir));
            app.manage(setup::Setups::open(&dir));
            Ok(())
        })
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(chat::Chat::default())
        .manage(term::Terms::default())
        .manage(code::Permissions::default())
        .manage(agents::Login::default())
        .invoke_handler(tauri::generate_handler![
            chat::send,
            chat::cancel,
            chat::reset,
            chat::conv_open,
            chat::conv_truncate,
            chat::conv_rewind,
            code::permission_answer,
            code::project_info,
            code::project_pick,
            code::worktree_remove,
            term::term_open,
            term::term_write,
            term::term_resize,
            term::term_close,
            term::term_rekey,
            workspace::ws_dir,
            workspace::ws_files,
            workspace::ws_status,
            workspace::ws_diff,
            workspace::ws_stat,
            workspace::ws_read,
            store::conv_list,
            store::conv_get,
            store::conv_rename,
            store::conv_delete,
            store::activity,
            store::prompt_list,
            store::prompt_save,
            store::prompt_delete,
            skills::skills_list,
            accounts::accounts_list,
            accounts::account_add,
            accounts::account_rename,
            accounts::account_use,
            accounts::account_remove,
            accounts::account_hint,
            setup::setup_get,
            setup::setup_set,
            usage::plan_usage,
            catalog::claude_catalog,
            clip::clipboard_image,
            rtk::rtk_available,
            lean::lean_mcps,
            store::conv_export,
            agents::agent_status,
            agents::agent_login,
            agents::agent_login_cancel,
            updater_configured
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Facet")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<term::Terms>().clear();
                tauri::async_runtime::block_on(app.state::<chat::Chat>().shutdown());
            }
        });
}
