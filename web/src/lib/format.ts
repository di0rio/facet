import { LOCALE_TAG, t } from "./i18n";

export const MB = 1024 * 1024;
export const fmtSize = (n: number) =>
  n < 1024 ? `${n} B` : n < MB ? `${Math.round(n / 1024)} KB` : `${(n / MB).toFixed(1)} MB`;

// Compact in the UI locale: 1900 reads "1.9K" (en) or "1,9 mil" (pt-BR).
export const tokenFmt = new Intl.NumberFormat(LOCALE_TAG, { notation: "compact", maximumFractionDigits: 1 });

export const fmtSecs = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);
export const fmtElapsed = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

// "at 14:30" within a day, "in 3 days" beyond it.
export function fmtReset(secs: number) {
  const ms = secs * 1000 - Date.now();
  if (ms <= 0) return t.app.resetNow;
  if (ms < 864e5)
    return t.app.resetAt({
      time: new Date(secs * 1000).toLocaleTimeString(LOCALE_TAG, { hour: "2-digit", minute: "2-digit" }),
    });
  const days = Math.round(ms / 864e5);
  return (days === 1 ? t.app.resetInDay : t.app.resetInDays)({ n: days });
}

const ago = new Intl.RelativeTimeFormat(LOCALE_TAG, { numeric: "auto", style: "short" });
/** "now", "5 min. ago", "yesterday". */
export function fmtAgo(ms: number) {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min === 0) return ago.format(0, "second");
  if (min < 60) return ago.format(-min, "minute");
  const h = Math.round(min / 60);
  return h < 24 ? ago.format(-h, "hour") : ago.format(-Math.round(h / 24), "day");
}

/** "now", "12m", "3h", "5d", "8w": beside a title, where the unit must not cost it room. */
export function fmtShort(ms: number, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - ms) / 60_000));
  if (min < 1) return t.app.now;
  if (min < 60) return `${min}m`;
  if (min < 1440) return `${Math.floor(min / 60)}h`;
  const d = Math.floor(min / 1440);
  return d < 14 ? `${d}d` : t.app.weeks({ n: Math.floor(d / 7) });
}

const clock = new Intl.DateTimeFormat(LOCALE_TAG, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayClock = new Intl.DateTimeFormat(LOCALE_TAG, {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23", // as the bots' schedule is written
});
/** "14:30" today, "Mon, Dec 21, 14:30" before: tells apart runs that "yesterday" would not. */
export const fmtWhen = (ms: number) =>
  (new Date(ms).toDateString() === new Date().toDateString() ? clock : dayClock).format(ms);

export const baseName = (path: string) =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop() || path;

/** An IME (Japanese, Chinese, Korean...) is mid-composition: its Enter confirms a candidate and
 * must not send. WebKit, which runs this app, can report `isComposing` false on that Enter;
 * keyCode 229 catches it. */
export function composing(e: KeyboardEvent | { nativeEvent: KeyboardEvent }) {
  const n = "nativeEvent" in e ? e.nativeEvent : e;
  return n.isComposing || n.keyCode === 229;
}

export const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* no clipboard permission in this webview: fall back below */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    /* ok stays false */
  }
  ta.remove();
  return ok;
}

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
