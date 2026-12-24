// Release builds on Windows are a GUI app: without this the exe opens a console window next to
// Facet, and closing that console kills the app. Debug builds keep the console for logs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod accounts;
mod acp;
mod agents;
mod attach;
mod catalog;
mod chat;
mod claude;
mod cli;
mod clip;
mod code;
mod forge;
mod import;
mod lean;
mod open;
mod roles;
mod rtk;
mod setup;
mod skills;
mod snapshot;
mod store;
mod term;
mod tray;
mod tree;
mod usage;
mod workspace;

use tauri::Manager;

/// An app started from an icon (Finder, the Dock, a Linux launcher) does not get the PATH the
/// shell's rc files build, so the CLIs (Homebrew, npm, nvm) and the `node` their scripts need are
/// not found. The login shell knows the user's real PATH; it is read once, at startup. Started
/// from a terminal, Facet already inherited it.
#[cfg(unix)]
fn login_path() {
    use std::io::IsTerminal;
    if std::io::stdin().is_terminal() {
        return;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let mut cmd = std::process::Command::new(shell);
    cmd.args(["-ilc", PRINT_PATH]);
    let path = shell_path(cmd, std::time::Duration::from_secs(5)).unwrap_or_else(|| {
        let now = std::env::var("PATH").unwrap_or_default();
        let home = std::env::var("HOME").unwrap_or_default();
        format!("{home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:{now}")
    });
    // SAFETY: called first thing in main, before Tauri or tokio start any thread. The reader in
    // `shell_path` may outlive a timeout, but it only reads a pipe and never the environment.
    unsafe { std::env::set_var("PATH", path) };
}

#[cfg(unix)]
const PRINT_PATH: &str = "printf '\\nFACET_PATH=%s\\n' \"$PATH\"";

/// The PATH a shell running `PRINT_PATH` sees after its rc files. The marker skips whatever those files print, and
/// reading stops at it, so something they leave running cannot hold the pipe open. An rc file
/// that never ends must not keep the window from opening: hence the limit.
#[cfg(unix)]
fn shell_path(mut cmd: std::process::Command, limit: std::time::Duration) -> Option<String> {
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let out = BufReader::new(child.stdout.take()?);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let found = out
            .split(b'\n')
            .map_while(Result::ok)
            .find_map(|l| Some(String::from_utf8_lossy(l.strip_prefix(b"FACET_PATH=")?).into()));
        let _ = tx.send(found);
    });
    let found: Option<String> = rx.recv_timeout(limit).ok().flatten();
    let _ = child.kill();
    let _ = child.wait();
    found.filter(|p| !p.is_empty())
}

fn main() {
    // Before login_path, which may run a shell for seconds, and the single-instance plugin.
    cli::before_start();
    #[cfg(unix)]
    login_path();
    tauri::Builder::default()
        // First, so a second launch stops here and only shows the running app's window.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            tray::show(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(store::Store::open(&dir.join("facet.db"))?);
            app.manage(accounts::Accounts::open(&dir));
            app.manage(setup::Setups::open(&dir));
            app.manage(tray::init(app.handle()));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window.state::<tray::Tray>().keeps_running()
            {
                api.prevent_close();
                let _ = window.hide();
            }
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
            import::import_list,
            import::import_run,
            chat::cancel,
            chat::conv_open,
            chat::conv_truncate,
            chat::conv_lighten,
            chat::conv_rewind,
            chat::conv_handoff,
            chat::conv_branch,
            chat::remote_control,
            chat::agent_offer,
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
            workspace::ws_branch,
            workspace::project_icon,
            workspace::ws_status,
            workspace::ws_diff,
            workspace::ws_stat,
            workspace::ws_read,
            workspace::ws_commit,
            forge::ws_sync,
            forge::ws_push,
            forge::ws_pr,
            forge::ws_pr_create,
            forge::ws_check_log,
            workspace::editors,
            workspace::open_in_editor,
            store::conv_list,
            store::conv_get,
            store::conv_rename,
            store::conv_pin,
            store::conv_archive,
            store::conv_delete,
            skills::skills_list,
            accounts::accounts_list,
            accounts::account_add,
            accounts::account_rename,
            accounts::account_use,
            accounts::account_remove,
            accounts::account_hint,
            setup::project_review,
            setup::project_trust,
            setup::setup_get,
            setup::setup_set,
            usage::plan_usage,
            catalog::claude_catalog,
            clip::clipboard_image,
            rtk::rtk_available,
            lean::lean_mcps,
            roles::roles_list,
            roles::role_save,
            roles::role_delete,
            roles::role_write,
            store::conv_export,
            agents::agent_status,
            agents::agent_versions,
            agents::agent_login,
            agents::agent_login_cancel,
            open::open_url,
            tray::tray_set,
        ])
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| cli::could_not_start(&e))
        .run(|app, event| match event {
            tauri::RunEvent::Exit => {
                app.state::<term::Terms>().clear();
                tauri::async_runtime::block_on(app.state::<chat::Chat>().shutdown());
            }
            // macOS: clicking the Dock icon brings back a window closed into the tray.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => tray::show(app),
            _ => {}
        });
}

#[cfg(all(test, unix))]
mod tests {
    use std::process::Command;
    use std::time::{Duration, Instant};

    /// A shell whose rc files are `rc`.
    fn shell(rc: &str) -> Command {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", &format!("{rc}\n{}", super::PRINT_PATH)]);
        cmd
    }

    #[test]
    fn shell_path_survives_noisy_and_stuck_rc_files() {
        let limit = Duration::from_secs(5);
        let start = Instant::now();
        let noisy = shell("PATH=/x/bin:$PATH; printf 'welcome'; sleep 8 &");
        let got = super::shell_path(noisy, limit).unwrap();
        assert!(got.starts_with("/x/bin:"), "{got}");
        assert!(start.elapsed() < limit, "waited for the background job");

        let stuck = shell("exec sleep 8");
        assert_eq!(super::shell_path(stuck, Duration::from_millis(200)), None);
        assert_eq!(super::shell_path(shell("exit 1"), limit), None);
    }
}
