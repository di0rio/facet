mod acp;
mod agents;
mod chat;
mod claude;

fn main() {
    tauri::Builder::default()
        .manage(chat::Chat::default())
        .manage(agents::Login::default())
        .invoke_handler(tauri::generate_handler![
            chat::send,
            chat::cancel,
            chat::reset,
            agents::agent_status,
            agents::agent_login,
            agents::agent_login_cancel
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Facet");
}
