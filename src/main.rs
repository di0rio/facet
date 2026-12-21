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
mod clip;
mod code;
mod forge;
mod import;
mod lean;
mod open;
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

/// macOS starts an app from Finder or the Dock with only /usr/bin:/bin:/usr/sbin:/sbin, so the
/// CLIs (Homebrew, npm) and the `node` their scripts need are not found. The login shell knows
/// the user's real PATH; it is read once, before any thread exists.
#[cfg(target_os = "macos")]
fn login_path() {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let out = std::process::Command::new(shell)
        .args(["-ilc", "printf '%s' \"$PATH\""])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output();
    let found = out
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
        .filter(|p| !p.is_empty());
    let path = found.unwrap_or_else(|| {
        let now = std::env::var("PATH").unwrap_or_default();
        format!("/opt/homebrew/bin:/usr/local/bin:{now}")
    });
    // SAFETY: called first thing in main, before Tauri or tokio start any thread.
    unsafe { std::env::set_var("PATH", path) };
}

fn main() {
    #[cfg(target_os = "macos")]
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
            store::conv_export,
            agents::agent_status,
            agents::agent_login,
            agents::agent_login_cancel,
            open::open_url,
            tray::tray_set,
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Facet")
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
