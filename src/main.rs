mod acp;
mod agents;
mod attach;
mod chat;
mod claude;
mod store;
mod tree;
mod usage;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(store::Store::open(&dir.join("facet.db"))?);
            Ok(())
        })
        .manage(chat::Chat::default())
        .manage(agents::Login::default())
        .invoke_handler(tauri::generate_handler![
            chat::send,
            chat::cancel,
            chat::reset,
            chat::conv_open,
            chat::conv_truncate,
            store::conv_list,
            store::conv_get,
            store::conv_rename,
            store::conv_delete,
            store::activity,
            usage::plan_usage,
            store::conv_export,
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
