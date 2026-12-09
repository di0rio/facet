// Closing the window into the tray (src/tray.rs). The choice lives in localStorage with the other
// view preferences; Rust only keeps it for the running app, so every start sends it again.
import { invoke } from "./api";
import { m } from "./i18n";
import { prefs } from "./storage";

export type TrayState = { available: boolean; close: boolean };

/** `close: null` = the user never chose, and Rust applies the default of the system. */
export function syncTray(): Promise<TrayState> {
  const v = prefs.get("facet.tray");
  return invoke<TrayState>("tray_set", {
    close: v === null ? null : v !== "off",
    open: m("Open Facet"),
    quit: m("Quit"),
  });
}
