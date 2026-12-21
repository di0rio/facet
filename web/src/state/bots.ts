// Bots: saved instructions that an agent runs by itself on a schedule, through the same `send` as
// a chat, so they use the plan like one. They only run while Facet is open (the tray counts), on
// this machine and with the user's own login. Each run is a chat of its own in the sidebar.
import { createStore } from "zustand/vanilla";
import { invoke } from "../lib/api";
import { type Bot, botPrompt, isDue, planFull } from "../lib/bots";
import { t } from "../lib/i18n";
import { prefs } from "../lib/storage";
import { failTurn, picks } from "./actions";
import { activeAccount, refreshUsage, usageOf } from "./catalog";
import { beginReply, dropEntry, entryOfId, newEntry, nextConv, putEntry, updateEntry, userItem } from "./chats";
import { paneOf } from "./panes";
import { setUnread } from "./ui";

export const bots = createStore<{ list: Bot[] }>(() => ({ list: prefs.json<Bot[]>("facet.bots", []) }));

function save(list: Bot[]) {
  prefs.set("facet.bots", JSON.stringify(list));
  bots.setState({ list });
}
export const putBot = (b: Bot) => {
  const { list } = bots.getState();
  save(list.some((x) => x.id === b.id) ? list.map((x) => (x.id === b.id ? b : x)) : [...list, b]);
};
export const removeBot = (id: string) => save(bots.getState().list.filter((b) => b.id !== id));
const patch = (id: string, p: Partial<Bot>) =>
  save(bots.getState().list.map((b) => (b.id === id ? { ...b, ...p } : b)));

async function lastAnswer(id: string | null) {
  if (!id) return "";
  try {
    const { messages } = await invoke<{ messages: { role: string; content: string }[] }>("conv_get", { id });
    return messages.findLast((x) => x.role === "agent")?.content ?? "";
  } catch {
    return ""; // the user deleted that chat
  }
}

const KEEP = 50;
/** The bot a conversation belongs to: its face stands for it there. */
export const botOf = (list: Bot[], conv: string | null) => (conv ? list.find((b) => b.runs.includes(conv)) : undefined);

/** The form's save. A run may have started while it was open: what the run wrote stays. */
export function saveBot(b: Bot) {
  const cur = bots.getState().list.find((x) => x.id === b.id);
  putBot({ ...b, last: cur?.last ?? b.last, runs: cur?.runs ?? b.runs, since: Date.now(), error: undefined });
}

/** No pane shows a bot's chats, so nothing else lets go of them: a bot that runs every hour would
 * keep them all in memory. The history has the chat; only its unread mark has to be kept. */
function forget(id: string | null) {
  const e = id ? entryOfId(id) : undefined;
  if (!id || !e || e.busy || paneOf(id) !== null) return;
  if (e.unread) setUnread(id, true);
  dropEntry(e.conv);
}

const starting = new Set<string>();
export const needsUser = (b: Bot) =>
  !!(b.last && entryOfId(b.last)?.items.some((it) => it.k === "perm" && !it.settled));
/** Why the last run failed, for the ones that started: `error` only knows those that did not. */
export function failure(b: Bot) {
  const last = b.last && entryOfId(b.last)?.items.findLast((it) => it.k === "assistant");
  return b.error ?? (last && last.k === "assistant" ? last.error : undefined);
}
export const isRunning = (b: Bot) => starting.has(b.id) || !!(b.last && entryOfId(b.last)?.busy);

export async function runBot(b: Bot) {
  if (isRunning(b)) return;
  starting.add(b.id);
  forget(b.last);
  // Marked before it starts: a run that fails waits for its next time instead of trying in a loop.
  patch(b.id, { since: Date.now(), error: undefined });
  const conv = nextConv();
  try {
    const text = botPrompt(b.instructions, await lastAnswer(b.last));
    const { opts } = picks({ accountPick: {} }, b.agent);
    putEntry(beginReply({ ...newEntry(conv, b.agent), items: [userItem(text)] }));
    const id = await invoke<string>("send", {
      conv,
      id: null,
      agent: b.agent,
      text,
      model: b.model || null,
      opts: {
        ...opts,
        effort: null, // the one picked in the composer is for the model picked there
        web: true, // without a folder it has no other tool
        skills: [],
        attachments: [],
        code: b.project ? { project: b.project.path, worktree: false } : null,
      },
    });
    updateEntry(conv, (e) => ({ ...e, id }));
    patch(b.id, { last: id, runs: [id, ...b.runs].slice(0, KEEP) });
    // Otherwise every run would be listed under the same first words of the instructions.
    invoke("conv_rename", { id, title: b.name }).catch(() => {});
  } catch (e) {
    const error = String(e).startsWith("facet:untrusted-project:") ? t.code.untrusted : String(e);
    failTurn(conv, error);
    dropEntry(conv); // no pane has it, and the list shows why
    patch(b.id, { error });
  } finally {
    starting.delete(b.id);
  }
}

/** Agents that report no limits (Cursor, OpenCode) are never held back: there is nothing to go by.
 * One start per tick, so bots due together do not all begin at once. */
async function tick() {
  const now = Date.now();
  const { list } = bots.getState();
  for (const b of list) {
    // Its last run may be waiting for a permission; the others go on.
    if (!isDue(b, now) || isRunning(b)) continue;
    const account = activeAccount(b.agent);
    await refreshUsage(b.agent, account).catch(() => {});
    if (planFull(usageOf(b.agent, account), now)) {
      // Still due: it goes when the window resets.
      if (b.error !== t.bots.planFull) patch(b.id, { error: t.bots.planFull });
      continue;
    }
    return runBot(b);
  }
}

export function startBots() {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    tick().finally(() => {
      busy = false;
    });
  }, 30_000);
  return () => clearInterval(timer);
}
