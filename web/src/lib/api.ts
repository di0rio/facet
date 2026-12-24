// The one door to the Rust side. Everything the UI asks of the backend goes through `invoke`
// and every event it hears through `listen`, so a remote client (the phone over a socket) can
// swap this file without the components noticing.
import { getVersion } from "@tauri-apps/api/app";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { backendError } from "./errors";

// The backend's errors are English strings; translated here so every caller shows them in the UI's
// language. Anything that is not a string is rethrown as it came.
export const invoke = <T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
  tauriInvoke<T>(cmd, args).catch((e) => {
    throw typeof e === "string" ? backendError(e) : e;
  });

export function listen<T>(event: string, handler: (payload: T) => void): () => void {
  const off = tauriListen<T>(event, (e) => handler(e.payload));
  return () => {
    off.then((f) => f()).catch(() => {});
  };
}

export const appWindow = getCurrentWindow();
export const webview = getCurrentWebview();
export const appVersion = getVersion;
export const checkUpdate = check;
export const relaunchApp = relaunch;

// Only when the window is in the background: in front, the reply itself is the notice.
export async function notify(title: string, body: string) {
  try {
    if (!(await isPermissionGranted()) && (await requestPermission()) !== "granted") return;
    sendNotification({ title, body });
  } catch {
    /* a missing notification service must not affect the chat */
  }
}
