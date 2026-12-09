// Auto-update via GitHub Releases. Never blocks the app: every failure ends in a message.
import type { Update } from "@tauri-apps/plugin-updater";
import { useEffect } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { checkUpdate, relaunchApp } from "../lib/api";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";

// A once-a-day check missed releases published right after it (the draft is not "latest" yet), so
// check on every launch and again every few hours while the app stays open.
const RECHECK = 6 * 36e5;

const updater = createStore<{
  pending: Update | null;
  /** Version the user closed the banner for; not shown again this session. */
  dismissed: string | null;
  banner: string | null;
  busy: boolean;
  /** Last status, for the About panel. */
  notice: string;
}>(() => ({ pending: null, dismissed: null, banner: null, busy: false, notice: "" }));

async function check(silent = false) {
  const s = updater.getState();
  if (s.busy) return;
  try {
    if (!silent) updater.setState({ notice: t.updater.checking });
    const pending = await checkUpdate();
    if (pending) {
      const text = t.updater.available({ version: pending.version });
      // A manual check always shows it; the timer respects a close.
      const show = !silent || pending.version !== updater.getState().dismissed;
      updater.setState({ pending, notice: `${text}.`, ...(show ? { banner: text } : {}) });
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
  let total = 0;
  let done = 0;
  try {
    await pending.downloadAndInstall((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength || 0;
      else if (ev.event === "Progress") {
        done += ev.data.chunkLength;
        updater.setState({ banner: `${t.updater.downloading}${total ? ` ${Math.round((done / total) * 100)}%` : ""}` });
      } else if (ev.event === "Finished") updater.setState({ banner: t.updater.installing });
    });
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
    const first = setTimeout(() => check(true), 5000);
    const again = setInterval(() => {
      if (!updater.getState().busy) check(true);
    }, RECHECK);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, []);
  return (
    <>
      {/* Always in the tree, unlike the banner, so the change is announced (see Toast). */}
      <div className="sr-only" role="status">
        {s.banner ?? ""}
      </div>
      <div className="update-banner glass" hidden={!s.banner}>
        <span>{s.banner}</span>
        <button type="button" disabled={s.busy} onClick={install}>
          {t.updater.restart}
        </button>
        {/* Closing would only hide it while downloading: the app would restart out of nowhere. */}
        {!s.busy && (
          <button
            type="button"
            className="update-x"
            aria-label={t.updater.later}
            data-tip={t.updater.later}
            onClick={() => updater.setState({ dismissed: s.pending?.version ?? null, banner: null })}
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
      <button type="button" onClick={() => check()}>
        {t.updater.check}
      </button>
      <span role="status">{notice}</span>
    </div>
  );
}
