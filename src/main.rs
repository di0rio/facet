mod acp;
mod chat;
mod claude;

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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(chat::Chat::default())
        .invoke_handler(tauri::generate_handler![
            chat::send,
            chat::cancel,
            chat::reset,
            updater_configured
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Facet");
}
