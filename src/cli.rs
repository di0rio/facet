//! What happens before the app exists: `--version` / `--help`, the Linux no-display check and
//! the few messages printed to a terminal. They follow the system language: the UI's own choice
//! lives in the webview's localStorage, which Rust cannot see this early.

use std::ffi::OsString;
use std::io::Write;

#[derive(Debug, PartialEq)]
enum Flag {
    Version,
    Help,
}

/// Any other argument is ignored on purpose: macOS and desktop launchers pass their own.
fn parse(args: impl IntoIterator<Item = OsString>) -> Option<Flag> {
    args.into_iter().find_map(|a| match a.to_str()? {
        "--version" | "-V" => Some(Flag::Version),
        "--help" | "-h" => Some(Flag::Help),
        _ => None,
    })
}

/// Call first in `main`: it exits the process when there is nothing to open.
pub fn before_start() {
    // args_os: `args` panics on an argument that is not Unicode.
    if let Some(flag) = parse(std::env::args_os().skip(1)) {
        attach_console(Stream::Out);
        let text = match flag {
            Flag::Version => concat!("facet ", env!("CARGO_PKG_VERSION")),
            Flag::Help => help(portuguese()),
        };
        // Not println!, which panics when stdout is closed.
        let _ = writeln!(std::io::stdout(), "{text}");
        std::process::exit(0);
    }
    // GTK would fail later with a panic that says nothing to the user.
    #[cfg(target_os = "linux")]
    {
        let var = std::env::var_os;
        // GDK tries wayland-0 when WAYLAND_DISPLAY is unset, so that session works too.
        let socket = var("XDG_RUNTIME_DIR").is_some_and(|dir| {
            !dir.is_empty() && std::path::Path::new(&dir).join("wayland-0").exists()
        });
        if !has_display(var("DISPLAY"), var("WAYLAND_DISPLAY"), socket) {
            fail(no_display(portuguese()));
        }
    }
}

/// For a start that Tauri refused.
pub fn could_not_start(e: &dyn std::fmt::Display) -> ! {
    let what = if portuguese() {
        "não foi possível iniciar"
    } else {
        "could not start"
    };
    fail(&format!("facet: {what}: {e}"))
}

fn fail(message: &str) -> ! {
    attach_console(Stream::Err);
    let _ = writeln!(std::io::stderr(), "{message}");
    std::process::exit(1);
}

fn help(pt: bool) -> &'static str {
    if pt {
        "Facet: app de desktop para conversar e programar com Claude, Codex, Gemini, Grok, Cursor e OpenCode.

Uso: facet [opção]

Opções:
  -h, --help     mostra esta ajuda
  -V, --version  mostra a versão"
    } else {
        "Facet: a desktop app to chat and code with Claude, Codex, Gemini, Grok, Cursor and OpenCode.

Usage: facet [option]

Options:
  -h, --help     show this help
  -V, --version  show the version"
    }
}

#[cfg(any(target_os = "linux", test))]
fn has_display(display: Option<OsString>, wayland: Option<OsString>, socket: bool) -> bool {
    let set = |v: Option<OsString>| v.is_some_and(|v| !v.is_empty());
    set(display) || set(wayland) || socket
}

#[cfg(any(target_os = "linux", test))]
fn no_display(pt: bool) -> &'static str {
    if pt {
        "facet: o Facet precisa de uma sessão gráfica; DISPLAY e WAYLAND_DISPLAY não estão definidas.
Rode pela área de trabalho ou com um display virtual (`xvfb-run facet`)."
    } else {
        "facet: Facet needs a graphical session; DISPLAY and WAYLAND_DISPLAY are not set.
Run it from the desktop, or with a virtual display (`xvfb-run facet`)."
    }
}

/// `values` are LC_ALL, LC_MESSAGES and LANG, in the order of precedence.
#[cfg(any(unix, test))]
fn env_is_pt(values: [Option<OsString>; 3]) -> bool {
    values
        .into_iter()
        .flatten()
        .find(|v| !v.is_empty())
        .is_some_and(|v| v.to_string_lossy().starts_with("pt"))
}

#[cfg(unix)]
fn portuguese() -> bool {
    env_is_pt(["LC_ALL", "LC_MESSAGES", "LANG"].map(std::env::var_os))
}

#[cfg(windows)]
fn portuguese() -> bool {
    // SAFETY: takes no arguments and only reads the user's settings.
    let id = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
    // The low ten bits are the primary language; 0x16 is Portuguese.
    id & 0x3ff == 0x16
}

enum Stream {
    Out,
    Err,
}

/// Release builds are GUI apps, with no console of their own: borrow the terminal's, or the
/// text goes nowhere. Not when `stream` already goes to a file or pipe: after a `>` or `|` typed
/// in cmd, AttachConsole would replace that handle and the text would miss it. Failing means
/// there is no parent console (or this build already has one).
fn attach_console(stream: Stream) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Storage::FileSystem::{
            FILE_TYPE_DISK, FILE_TYPE_PIPE, GetFileType,
        };
        use windows_sys::Win32::System::Console::{
            ATTACH_PARENT_PROCESS, AttachConsole, GetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE,
        };
        let id = match stream {
            Stream::Out => STD_OUTPUT_HANDLE,
            Stream::Err => STD_ERROR_HANDLE,
        };
        // SAFETY: plain Win32 calls, no pointers; a null or invalid handle has no file type.
        unsafe {
            if !matches!(
                GetFileType(GetStdHandle(id)),
                FILE_TYPE_DISK | FILE_TYPE_PIPE
            ) {
                AttachConsole(ATTACH_PARENT_PROCESS);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = stream;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flags() {
        let flag = |args: &[&str]| parse(args.iter().map(OsString::from));
        assert_eq!(flag(&["--version"]), Some(Flag::Version));
        assert_eq!(flag(&["-V"]), Some(Flag::Version));
        assert_eq!(flag(&["--help"]), Some(Flag::Help));
        assert_eq!(flag(&["-psn_0_1", "-h"]), Some(Flag::Help));
        assert_eq!(flag(&["-v", "--other", "file"]), None);
        assert_eq!(flag(&[]), None);
    }

    #[test]
    fn display() {
        let v = |s: &str| Some(OsString::from(s));
        assert!(has_display(v(":0"), None, false));
        assert!(has_display(None, v("wayland-1"), false));
        assert!(has_display(None, None, true));
        assert!(!has_display(None, None, false));
        assert!(!has_display(v(""), v(""), false));
        for pt in [false, true] {
            assert!(no_display(pt).contains("xvfb-run facet"));
        }
    }

    #[test]
    fn language_from_env() {
        let v = |s: &str| Some(OsString::from(s));
        assert!(env_is_pt([None, None, v("pt_BR.UTF-8")]));
        assert!(env_is_pt([v(""), v("pt_PT"), v("en_US")]));
        assert!(!env_is_pt([v("C"), None, v("pt_BR")]));
        assert!(!env_is_pt([None, None, None]));
    }
}
