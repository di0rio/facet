mod acp;
mod attach;
mod chat;
mod claude;

fn main() {
    tauri::Builder::default()
        .manage(chat::Chat::default())
        .invoke_handler(tauri::generate_handler![
            chat::send,
            chat::cancel,
            chat::reset
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Facet");
}
