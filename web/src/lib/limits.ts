// When a plan window crosses 80% and then 95%, the user hears it once per window and cycle.

export type LimitWindow = { name: string; used: number; resetsAt?: number };
export type Warned = Record<string, number>;

const LEVELS = [95, 80];
export const levelOf = (used: number) => LEVELS.find((l) => used * 100 >= l) ?? 0;

/** The windows that just reached a new level, and the record to keep. A window's cycle is its
 * reset time, so the same 80% is not repeated until the window starts over. */
export function limitAlerts(prefix: string, windows: LimitWindow[], warned: Warned, nowSec: number) {
  const next: Warned = {};
  // Records of cycles that already reset are dropped, so the list does not grow forever.
  for (const [k, v] of Object.entries(warned)) {
    const at = Number(k.split("@")[1]);
    if (!at || at > nowSec) next[k] = v;
  }
  const alerts: { window: LimitWindow; level: number }[] = [];
  for (const w of windows) {
    const level = levelOf(w.used);
    if (!level) continue;
    const k = `${prefix}:${w.name}@${w.resetsAt ?? ""}`;
    if ((next[k] ?? 0) >= level) continue;
    next[k] = level;
    alerts.push({ window: w, level });
  }
  return { alerts, warned: next };
}
