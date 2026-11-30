//! Pasting a screenshot on Linux. WebKitGTK does not hand clipboard images to the page's paste
//! event, so when a paste brings no file and no text, the UI asks for the image here. GTK owns
//! the clipboard and only answers on its main thread. Windows and macOS webviews give the page
//! the image themselves, so there this answers nothing.

#[tauri::command]
pub async fn clipboard_image(app: tauri::AppHandle) -> Result<Option<String>, String> {
    #[cfg(target_os = "linux")]
    {
        use base64::Engine;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
            let png = clipboard
                .wait_for_image()
                .and_then(|pixbuf| pixbuf.save_to_bufferv("png", &[]).ok());
            let _ = tx.send(png);
        })
        .map_err(|e| e.to_string())?;
        let png = rx.await.ok().flatten();
        Ok(png.map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes)))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Ok(None)
    }
}
