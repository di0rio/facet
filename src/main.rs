mod acp;
mod agents;
mod chat;
mod claude;
mod code;
mod store;
mod tree;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(store::Store::open(&dir.join("facet.db"))?);
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .manage(chat::Chat::default())
        .manage(code::Permissions::default())
        .manage(agents::Login::default())
        .invoke_handler(tauri::generate_handler![
            chat::send,
            chat::cancel,
            chat::reset,
            chat::conv_open,
            code::permission_answer,
            code::project_info,
            code::project_pick,
            code::worktree_remove,
            store::conv_list,
            store::conv_get,
            store::conv_rename,
            store::conv_delete,
            agents::agent_status,
            agents::agent_login,
            agents::agent_login_cancel
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Facet")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                tauri::async_runtime::block_on(app.state::<chat::Chat>().shutdown());
            }
        });
}
