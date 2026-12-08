//! Hands web links to the system browser. The webview must never navigate: it is the app's
//! only window, and a link in agent output would replace the chat.

use std::process::{Command, Stdio};

/// Only web and mail links. Agent output is untrusted: `file:`, `javascript:` or a custom
/// scheme handed to the system opener could start a local program.
fn allowed(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let scheme_ok = ["http://", "https://", "mailto:"]
        .iter()
        .any(|p| lower.starts_with(p));
    scheme_ok && !url.chars().any(|c| c.is_control() || c.is_whitespace())
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !allowed(&url) {
        return Err(format!("not a web link: {url}"));
    }
    #[cfg(target_os = "linux")]
    let mut cmd = Command::new("xdg-open");
    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("open");
    // Not `cmd /c start`: cmd would read `&` in a query string as a second command.
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    let mut child = cmd
        .arg(&url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Reaped off the command thread, or each opened link would leave a zombie behind.
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::allowed;

    #[test]
    fn only_web_and_mail_links_go_out() {
        assert!(allowed("https://claude.ai/code/session_1?a=1&b=2"));
        assert!(allowed("HTTP://example.com"));
        assert!(allowed("mailto:a@b.c"));
        assert!(!allowed("file:///etc/passwd"));
        assert!(!allowed("javascript:alert(1)"));
        assert!(!allowed("vscode://open"));
        assert!(!allowed("https://a.b/\nx"));
    }
}
