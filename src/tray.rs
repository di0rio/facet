//! The tray icon, and closing the window into it: a long reply keeps running with the window
//! closed, and the notification says when it ends. "Quit" in the tray menu really quits.

use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WebviewWindow, Wry};

pub struct Tray {
    /// None when the tray library is missing: then closing the window quits, as before.
    items: Option<(MenuItem<Wry>, MenuItem<Wry>)>,
    /// The user's choice and a visible tray, both: set by `tray_set`.
    close_to_tray: AtomicBool,
}

impl Tray {
    /// Whether closing the window should hide it instead of quitting.
    pub fn keeps_running(&self) -> bool {
        self.close_to_tray.load(Ordering::Relaxed)
    }
}

/// Linux: the library loads even where nothing shows the icon (GNOME without the AppIndicator
/// extension). Tray icons appear only when a StatusNotifier host owns this name on the session bus;
/// asked on every `tray_set`, since the extension may start after Facet.
#[cfg(target_os = "linux")]
fn host_visible() -> bool {
    use gtk::gio;
    use gtk::glib::{ToVariant, VariantTy};
    let Ok(bus) = gio::bus_get_sync(gio::BusType::Session, None::<&gio::Cancellable>) else {
        return false;
    };
    bus.call_sync(
        Some("org.freedesktop.DBus"),
        "/org/freedesktop/DBus",
        "org.freedesktop.DBus",
        "NameHasOwner",
        Some(&("org.kde.StatusNotifierWatcher",).to_variant()),
        Some(VariantTy::new("(b)").expect("valid type")),
        gio::DBusCallFlags::NONE,
        500,
        None::<&gio::Cancellable>,
    )
    .ok()
    .and_then(|v| v.get::<(bool,)>())
    .is_some_and(|(owned,)| owned)
}

#[cfg(not(target_os = "linux"))]
fn host_visible() -> bool {
    true
}

pub fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows().into_values().next()
}

/// Brings the window back from the tray, the taskbar or behind other windows.
pub fn show(app: &AppHandle) {
    if let Some(w) = main_window(app) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn build(app: &AppHandle) -> tauri::Result<(MenuItem<Wry>, MenuItem<Wry>)> {
    // English until the UI sends its labels (`tray_set`), a moment after start.
    let open = MenuItem::with_id(app, "open", "Open Facet", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Facet")
        .menu(&menu)
        // Left click opens the window, the menu stays on the right one (Windows, macOS; Linux
        // trays only report the menu).
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "open" => show(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = e
            {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok((open, quit))
}

pub fn init(app: &AppHandle) -> Tray {
    // On Linux the icon needs libayatana-appindicator3, loaded at run time; without it the loader
    // panics. A missing tray must not take the app down with it.
    let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| build(app)));
    let items = match built {
        Ok(Ok(items)) => Some(items),
        Ok(Err(e)) => {
            eprintln!("facet: no tray icon: {e}");
            None
        }
        Err(_) => {
            eprintln!("facet: no tray icon: the system tray library could not be loaded");
            None
        }
    };
    Tray {
        items,
        close_to_tray: AtomicBool::new(false),
    }
}

/// Default when the user never chose. Off on Linux: GNOME shows no tray icons without an
/// extension, and a hidden window with no icon would look like a quit that left agents running.
const DEFAULT_CLOSE: bool = !cfg!(target_os = "linux");

#[derive(Serialize)]
pub struct TrayState {
    available: bool,
    close: bool,
}

/// The UI sends the user's choice (`None` = never chose) and the menu labels in its language.
/// Async, so the D-Bus question (up to 500 ms on a stuck bus) runs off the main thread.
#[tauri::command]
pub async fn tray_set(
    tray: tauri::State<'_, Tray>,
    close: Option<bool>,
    open: String,
    quit: String,
) -> Result<TrayState, String> {
    let close = close.unwrap_or(DEFAULT_CLOSE);
    let available = tray.items.is_some() && host_visible();
    tray.close_to_tray
        .store(close && available, Ordering::Relaxed);
    if let Some((o, q)) = &tray.items {
        let _ = o.set_text(open);
        let _ = q.set_text(quit);
    }
    Ok(TrayState { available, close })
}
