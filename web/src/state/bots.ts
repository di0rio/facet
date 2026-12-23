// Bots: saved instructions that an agent runs by itself on a schedule, through the same `send` as
// a chat, so they use the plan like one. They only run while Facet is open (the tray counts), on
// this machine and with the user's own login. Each run is a chat of its own, reached through
// its bot.
import { createStore } from "zustand/vanilla";
import { invoke } from "../lib/api";
import { type Bot, botPrompt, isDue, nameFrom, planFull } from "../lib/bots";
import { t } from "../lib/i18n";
import { BOT_SHAPES } from "../lib/portrait";
import { leaveFrom } from "../lib/spring";
import { prefs } from "../lib/storage";
import { readSchedule } from "../lib/when";
import { failTurn, loadSkills, namedSkills, newChat, openConv, picks } from "./actions";
import { activeAccount, refreshUsage, usageOf } from "./catalog";
import { beginReply, dropEntry, entryOfId, newEntry, nextConv, putEntry, updateEntry, userItem } from "./chats";
import { getPane, layout, paneAgent, paneOf, setPane } from "./panes";
import { signal } from "./signals";
import { setUnread, toast, ui } from "./ui";

export const bots = createStore<{ list: Bot[] }>(() => ({
  list: prefs
    .json<Bot[]>("facet.bots", [])
    // Made while bots were being built, when the schedule was a form: they wait to be told when.
    .map((b) => (b.slot === undefined ? { ...b, slot: null } : b)),
}));

function save(list: Bot[]) {
  prefs.set("facet.bots", JSON.stringify(list));
  bots.setState({ list });
}
const putBot = (b: Bot) => {
  const { list } = bots.getState();
  save(list.some((x) => x.id === b.id) ? list.map((x) => (x.id === b.id ? b : x)) : [...list, b]);
};
/** Its runs are the user's chats: they go to Archived, not away. */
export function removeBot(id: string) {
  const b = bots.getState().list.find((x) => x.id === id);
  for (const run of b?.runs ?? []) archive(run);
  save(bots.getState().list.filter((x) => x.id !== id));
  if (b?.runs.length) toast(t.bots.deleted);
}
const archive = (id: string) => void invoke("conv_archive", { id, on: true }).catch(() => {});
export const pauseBot = (b: Bot) => patch(b.id, { on: !b.on, since: Date.now(), error: undefined });

// ---------- Making one: a new chat whose first message is what it does
/** A face nobody has yet, while there are any. */
const freshShape = () => BOT_SHAPES.find((p) => !bots.getState().list.some((b) => b.shape === p)) ?? "tile";
/** "New bot": a new chat with the bot's bar over it. What was typed in it stays. */
export function newBot() {
  const key = layout.getState().focused;
  if (getPane(key)?.chatting) newChat(key);
  ui.setState({ settings: false });
  // One bot, one agent, and every run in the same folder.
  setPane(key, (p) => ({
    making: p.making ?? { shape: freshShape() },
    alsoAsk: [],
    planning: false,
    worktree: false,
  }));
  signal(key, "focusDraft");
}

/** That chat is being sent: its bot is there at once, so its bar comes with the chat. */
export function bornBot(key: number, text: string): string | null {
  const p = getPane(key);
  if (!p?.making) return null;
  const agent = paneAgent(p);
  const { model, opts } = picks(p, agent);
  const id = crypto.randomUUID();
  leaveFrom(document.querySelector(`.pane[data-key="${key}"] .bot-hero .bot-portrait`)); // on to the bar
  starting.add(id);
  putBot({
    ...p.making,
    id,
    name: nameFrom(readSchedule(text).task) || t.bots.unnamed,
    agent,
    model: model ?? "",
    effort: opts.effort,
    instructions: text,
    slot: readSchedule(text).slot,
    project: p.mode === "code" ? p.project : null,
    on: true,
    since: Date.now(),
    last: null,
    runs: [],
  });
  setPane(key, { bot: id, making: null });
  return id;
}
export function bornStarted(bot: string, conv: string) {
  starting.delete(bot);
  const b = bots.getState().list.find((x) => x.id === bot);
  if (!b) return archive(conv); // deleted while it started
  patch(bot, { last: conv, runs: [conv] });
  invoke("conv_rename", { id: conv, title: b.name }).catch(() => {});
}
/** Nothing ran, so there is no bot; the chat shows why, and the next message there tries again. */
export function bornFailed(bot: string, key: number, conv: number) {
  starting.delete(bot);
  const b = bots.getState().list.find((x) => x.id === bot);
  save(bots.getState().list.filter((x) => x.id !== bot));
  if (b && getPane(key)?.conv === conv) setPane(key, { bot: null, making: { shape: b.shape } });
}

// ---------- Going to a bot
/** The bot a pane shows: by its chat, or by itself while the first one starts. */
export const paneBot = (list: Bot[], p: { openId: string | null; bot: string | null }) =>
  botOf(list, p.openId) ?? list.find((b) => b.id === p.bot);
/** On the right there is room for one: it takes the place of the files and the terminal. */
export function togglePanel(key: number) {
  const open = !getPane(key)?.botPanel;
  if (open && key === 0) prefs.set("facet.dock", "closed"); // as when it is closed by hand
  setPane(key, open ? { botPanel: true, dockWanted: false } : { botPanel: false });
}
/** Its latest chat still there, if any. */
export const latestRun = (b: Bot) => {
  const { convs } = ui.getState();
  return b.runs.find((id) => convs.some((c) => c.id === id));
};
/** Runs it now and follows it, in the pane where that was asked. */
export async function runInPane(b: Bot, key: number) {
  const from = getPane(key)?.conv;
  const id = await runBot(b);
  // Starting takes seconds: whoever went elsewhere meanwhile is not pulled back.
  if (id && getPane(key)?.conv === from) openConv(key, id);
}

/** "Every day, 09:00". */
export const when = ({ slot, on }: Pick<Bot, "slot" | "on">) =>
  !slot
    ? t.bots.byHand
    : !on
      ? t.bots.paused
      : slot.every === "hourly"
        ? t.bots.hourly
        : `${t.bots[slot.every]}, ${[slot.hour, slot.minute ?? 0].map((n) => String(n).padStart(2, "0")).join(":")}`;
const patch = (id: string, p: Partial<Bot>) =>
  save(bots.getState().list.map((b) => (b.id === id ? { ...b, ...p } : b)));

export async function lastAnswer(id: string | null) {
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

export const editBot = (id: string, p: Partial<Pick<Bot, "name" | "shape">>) => patch(id, p);
export function instruct(b: Bot, instructions: string) {
  const { slot } = readSchedule(instructions);
  // Due from now on: at 10:00, a bot just set for 9:00 must not run at once.
  const moved = JSON.stringify(slot) !== JSON.stringify(b.slot);
  patch(b.id, { instructions, slot, ...(moved && { since: Date.now(), error: undefined }) });
}
/** Its latest chat goes by its name too, in the title bar and in a search. */
export function nameChats(id: string) {
  const b = bots.getState().list.find((x) => x.id === id);
  const shown = ui.getState().convs.find((c) => c.id === b?.last);
  if (b?.last && shown?.title !== b.name) invoke("conv_rename", { id: b.last, title: b.name }).catch(() => {});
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

/** The new chat's id, or null when it did not start. */
export async function runBot(b: Bot): Promise<string | null> {
  if (isRunning(b)) return null;
  starting.add(b.id);
  forget(b.last);
  // Marked before it starts: a run that fails waits for its next time instead of trying in a loop.
  patch(b.id, { since: Date.now(), error: undefined });
  const conv = nextConv();
  try {
    const text = botPrompt(b.instructions, await lastAnswer(b.last));
    await loadSkills();
    const { opts } = picks({ accountPick: {}, planning: false }, b.agent);
    putEntry(beginReply({ ...newEntry(conv, b.agent), items: [userItem(text)] }));
    const id = await invoke<string>("send", {
      conv,
      id: null,
      agent: b.agent,
      text,
      model: b.model || null,
      opts: {
        ...opts,
        effort: b.effort ?? null,
        web: true, // without a folder it has no other tool
        skills: namedSkills(b.instructions),
        attachments: [],
        code: b.project ? { project: b.project.path, worktree: false } : null,
      },
    });
    updateEntry(conv, (e) => ({ ...e, id }));
    const cur = bots.getState().list.find((x) => x.id === b.id);
    if (!cur) archive(id); // deleted while it started: the chat goes where its others went
    patch(b.id, { last: id, runs: [id, ...(cur?.runs ?? [])].slice(0, KEEP) });
    // Past what its own list shows, a run would turn up among the user's chats.
    for (const old of cur?.runs.slice(KEEP - 1) ?? []) archive(old);
    // Otherwise every run would be listed under the same first words of the instructions.
    invoke("conv_rename", { id, title: b.name }).catch(() => {});
    return id;
  } catch (e) {
    const error = String(e).startsWith("facet:untrusted-project:") ? t.code.untrusted : String(e);
    failTurn(conv, error);
    dropEntry(conv); // no pane has it, and the list shows why
    patch(b.id, { error });
    return null;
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
    await runBot(b);
    return;
  }
}

export function startBots() {
  // Facet closed while its first run was starting: nobody saw it begin, and it has no chat to open.
  save(bots.getState().list.filter((b) => b.runs.length || starting.has(b.id)));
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
