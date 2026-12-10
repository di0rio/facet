// The one-line summary of a run of tools and reasoning (components/thread/Activity.tsx). Apart
// from React so it can be tested.
import type { Item } from "../state/chats";
import { fmtSecs } from "./format";
import { t } from "./i18n";

export type Step = Item & { k: "tool" | "think" };

const KIND: Record<string, "cmd" | "read" | "edit" | "search" | "fetch"> = {
  execute: "cmd",
  read: "read",
  edit: "edit",
  write: "edit",
  delete: "edit",
  move: "edit",
  search: "search",
  fetch: "fetch",
};
export const isLive = (s: Step) => (s.k === "think" ? !s.done : s.status === "running" || s.status === "pending");

/** The line's bright verb and its muted rest, e.g. ["Ran", "6 commands, read 2 files (1 failed)"]. */
export function summary(steps: Step[], live: boolean): [string, string] {
  const n: Record<string, number> = {};
  let secs = 0;
  let failed = 0;
  for (const s of steps) {
    if (s.k === "think") {
      secs += s.secs ?? 0;
      continue;
    }
    const k = KIND[s.tool] ?? "other";
    n[k] = (n[k] ?? 0) + 1;
    if (s.status === "failed") failed++;
  }
  const a = t.activity;
  const fail = failed ? ` (${(failed === 1 ? a.failed : a.faileds)({ n: failed })})` : "";
  const counted = Object.keys(n);
  // Only reads and searches: the agent is looking around.
  if (counted.length && counted.every((k) => k === "read" || k === "search")) {
    const parts = [
      n.read && (n.read === 1 ? a.file : a.files({ n: n.read })),
      n.search && (n.search === 1 ? a.searchN : a.searchesN({ n: n.search })),
    ].filter(Boolean);
    return [live ? a.exploring : a.explored, parts.join(", ") + fail];
  }
  const parts: string[] = [];
  const add = (k: string, one: string, many: (v: { n: number }) => string) => {
    if (n[k]) parts.push(n[k] === 1 ? one : many({ n: n[k] }));
  };
  add("cmd", a.cmd, a.cmds);
  add("edit", a.edit, a.edits);
  add("read", a.read, a.reads);
  add("search", a.search, a.searches);
  add("fetch", a.fetch, a.fetches);
  add("other", a.other, a.others);
  if (!parts.length) return [live ? a.thinkingV : a.thoughtV, secs ? fmtSecs(secs) : ""];
  // "ran 6 commands, edited 1 file" → "Ran" + "6 commands, edited 1 file"
  const text = parts.join(", ");
  const cut = text.indexOf(" ");
  return [text[0].toUpperCase() + text.slice(1, cut), text.slice(cut + 1) + fail];
}
