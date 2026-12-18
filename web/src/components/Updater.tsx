// Auto-update via GitHub Releases. Never blocks the app: every failure ends in a message.
import type { Update } from "@tauri-apps/plugin-updater";
import { useEffect } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { checkUpdate, relaunchApp } from "../lib/api";
import { t } from "../lib/i18n";
import { layout } from "../state/panes";
import { signal } from "../state/signals";
import { Icon } from "./Icon";

// There is no push from GitHub, so "as soon as it is out" means asking often: right after launch,
// every half hour, and when the window comes back to the front (at most every ten minutes).
const RECHECK = 30 * 6e4;
const FOCUS_GAP = 10 * 6e4;
let lastCheck = 0;

const updater = createStore<{
  pending: Update | null;
  /** Downloaded in the background: the button only has to install and restart. */
  ready: boolean;
  /** Version the user closed the banner for; not shown again this session. */
  dismissed: string | null;
  banner: string | null;
  busy: boolean;
  /** Last status, for the About panel. */
  notice: string;
}>(() => ({ pending: null, ready: false, dismissed: null, banner: null, busy: false, notice: "" }));

// The download started as soon as the update was found; install() waits for it instead of
// fetching the same files a second time.
let fetching: Promise<boolean> | null = null;
function prefetch(update: Update) {
  fetching = update
    .download()
    .then(() => {
      if (updater.getState().pending !== update) return false;
      const s = updater.getState();
      updater.setState({
        ready: true,
        ...(s.banner && !s.busy ? { banner: t.updater.ready({ version: update.version }) } : {}),
      });
      return true;
    })
    .catch((e) => {
      console.warn("updater: background download failed", e);
      return false; // install() downloads it then
    });
}

async function check(silent = false) {
  const s = updater.getState();
  if (s.busy) return;
  lastCheck = Date.now();
  try {
    if (!silent) updater.setState({ notice: t.updater.checking });
    const found = await checkUpdate();
    if (found) {
      const fresh = found.version !== s.pending?.version;
      // Same version again: keep the object that holds the background download. A new one has
      // no bytes, and `install()` on it throws, so the update failed after any re-check.
      const pending = fresh || !s.pending ? found : s.pending;
      if (pending !== found) found.close().catch(() => {});
      const ready = !fresh && s.ready;
      const text = ready
        ? t.updater.ready({ version: pending.version })
        : t.updater.available({ version: pending.version });
      // A manual check always shows it; the timer respects a close.
      const show = !silent || pending.version !== updater.getState().dismissed;
      updater.setState({ pending, ready, notice: `${text}.`, ...(show ? { banner: text } : {}) });
      if (fresh) prefetch(pending);
    } else if (!silent) updater.setState({ notice: t.updater.latest });
  } catch (e) {
    if (!silent) updater.setState({ notice: t.updater.checkFailed });
    console.warn("updater:", e);
  }
}

async function install() {
  const { pending, busy } = updater.getState();
  if (!pending || busy) return;
  updater.setState({ busy: true });
  try {
    if (fetching && !updater.getState().ready) {
      updater.setState({ banner: t.updater.downloading });
      await fetching;
    }
    if (updater.getState().ready) {
      updater.setState({ banner: t.updater.installing });
      await pending.install();
    } else {
      let total = 0;
      let done = 0;
      await pending.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength || 0;
        else if (ev.event === "Progress") {
          done += ev.data.chunkLength;
          updater.setState({
            banner: `${t.updater.downloading}${total ? ` ${Math.round((done / total) * 100)}%` : ""}`,
          });
        } else if (ev.event === "Finished") updater.setState({ banner: t.updater.installing });
      });
    }
    updater.setState({ banner: t.updater.restarting });
    await relaunchApp();
  } catch (e) {
    console.warn("updater:", e);
    updater.setState({ busy: false, banner: t.updater.failed, notice: t.updater.installFailed });
  }
}

export function UpdateBanner() {
  const s = useStore(updater);
  // A few seconds after launch so it never competes with startup.
  useEffect(() => {
    // A moment after launch, so the first paint never waits on the network.
    const first = setTimeout(() => check(true), 1500);
    const again = setInterval(() => check(true), RECHECK);
    const focus = () => Date.now() - lastCheck > FOCUS_GAP && check(true);
    addEventListener("focus", focus);
    return () => {
      clearTimeout(first);
      clearInterval(again);
      removeEventListener("focus", focus);
    };
  }, []);
  return (
    <>
      {/* Always in the tree, unlike the banner, so the change is announced (see Toast). */}
      <div className="sr-only" role="status">
        {s.banner ?? ""}
      </div>
      <div className="update-banner" hidden={!s.banner}>
        <span className="update-text">{s.banner}</span>
        <button type="button" className="btn sm update-go" aria-disabled={s.busy} onClick={install}>
          {t.updater.restart}
        </button>
        {/* Closing would only hide it while downloading: the app would restart out of nowhere. */}
        {!s.busy && (
          <button
            type="button"
            className="icon-btn update-x"
            aria-label={t.updater.later}
            data-tip={t.updater.later}
            onClick={() => {
              updater.setState({ dismissed: s.pending?.version ?? null, banner: null });
              signal(layout.getState().focused, "focusDraft");
            }}
          >
            <Icon id="w-close" />
          </button>
        )}
      </div>
    </>
  );
}

/** Settings > About: the button and the status line. */
export function UpdateCheck() {
  const notice = useStore(updater, (s) => s.notice);
  return (
    <div className="s-row" id="about-update">
      <button type="button" className="btn" onClick={() => check()}>
        {t.updater.check}
      </button>
      <span role="status">{notice}</span>
    </div>
  );
}
