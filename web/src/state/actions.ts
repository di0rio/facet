// What the chat does, apart from drawing it: sending, the queue, opening and leaving chats,
// redoing a turn. The agents run in Rust (src/chat.rs), which also writes the history.

import { splitPane } from "../components/Split";
import { AGENT_NAMES, type Agent } from "../lib/agents";
import { invoke, notify } from "../lib/api";
import { botPrompt } from "../lib/bots";
import { dropDraft, savedDraft } from "../lib/drafts";
import { baseName, copyText } from "../lib/format";
import { t } from "../lib/i18n";
import { loadHighlight } from "../lib/markdown";
import { plans, savePlan } from "../lib/plans";
import { prefs } from "../lib/storage";
import { rekeyTerms } from "../lib/terminals";
import { agents, refreshStatus, sendBlock } from "./agents";
import { bornBot, bornFailed, bornStarted } from "./bots";
import {
  activeAccount,
  bumpPicks,
  catalog,
  fetchOffer,
  forgetUsageFetch,
  loadClaudeCatalog,
  normWindows,
  pickedEffort,
  pickedModel,
  refreshUsage,
  setOptions,
  setUsage,
  type Window,
} from "./catalog";
import {
  assistantItem,
  beginReply,
  type ChatEvent,
  chats,
  ctxById,
  dropEntry,
  type Entry,
  type FileChip,
  finishTurn,
  getEntry,
  type Item,
  newEntry,
  nextConv,
  putEntry,
  replay,
  setChatHooks,
  type Usage,
  updateEntry,
  userItem,
  withNotice,
} from "./chats";
import {
  getPane,
  lastMode,
  layout,
  leaves,
  type Mention,
  type Pane,
  paneAgent,
  paneOf,
  parentOf,
  setPane,
  shownElsewhere,
  uncover,
} from "./panes";
import { signal } from "./signals";
import { ensureTrust, UNTRUSTED } from "./trust";
import { loadConvs, setUnread, toast, ui } from "./ui";

export const pickedAccount = (p: Pick<Pane, "accountPick">, agent: Agent) =>
  p.accountPick[agent] ?? activeAccount(agent);

const sending: Record<number, Promise<unknown>> = {};

/** The pane on screen for view `conv`, if any. */
const paneOfConv = (conv: number) => Object.values(layout.getState().panes).find((p) => p.conv === conv);

export function addNotice(key: number, text: string) {
  const p = getPane(key);
  if (!p) return;
  const e = getEntry(p.conv);
  if (e) putEntry(withNotice(e, text));
  else putEntry(withNotice(newEntry(p.conv, paneAgent(p), p.openId), text));
}

/** What Claude may do in Code mode without asking. `on` and `off` are what the old switch saved. */
export type Permission = "auto" | "edits" | "ask";
const PERMISSIONS = { auto: "on", edits: "edits", ask: "off" } as const;
export function permissionPick(): Permission {
  const v = prefs.get("facet.autoMode");
  return v === "off" ? "ask" : v === "edits" ? "edits" : "auto";
}
export function setPermission(pick: Permission) {
  prefs.set("facet.autoMode", PERMISSIONS[pick]);
  bumpPicks();
}

export function setPlanning(key: number, planning: boolean) {
  setPane(key, { planning });
  const p = getPane(key);
  if (p?.openId) savePlan(p.openId, planning, getEntry(p.conv)?.planned ?? false);
}

/** Out of plan mode, with the go-ahead: the same session does what it planned. */
export function carryOutPlan(key: number) {
  setPlanning(key, false);
  signal(key, "focusDraft"); // the button that asked goes away
  send(key, t.modes.go);
}

// What a send carries besides the message. Remote Control starts Claude with the same, so the next
// send does not restart it (and change its link).
export function picks(p: Pick<Pane, "accountPick" | "planning">, agent: Agent) {
  return {
    model: pickedModel(agent) || null,
    opts: {
      autocompact: prefs.get("facet.autocompact") === "off" ? null : "auto",
      terse: prefs.get("facet.terse") !== "off",
      rtk: prefs.get("facet.rtk") !== "off",
      lean: prefs.get("facet.leanCode") !== "off",
      permission: p.planning ? "plan" : permissionPick(),
      mcps: prefs.json<string[]>("facet.leanCode.mcps", []),
      noSubagents: prefs.get("facet.subagents") === "off",
      lightenIdle: prefs.get("facet.lightenIdle") !== "off",
      idleCompact: prefs.get("facet.idleCompact") === "on", // off unless turned on
      web: prefs.get("facet.chatWeb") === "on", // off unless turned on
      account: pickedAccount(p, agent),
      effort: pickedEffort(agent) || null,
    },
  };
}

// ---------- Skills on demand (src/skills.rs): loaded ahead so send() can spot named skills.
export type Skill = { name: string; description: string; usesFiles?: boolean };
let skillList: Skill[] = [];
let skillsAt = 0;
export async function loadSkills() {
  if (Date.now() - skillsAt < 5000) return skillList; // new installs show up without a restart
  skillsAt = Date.now();
  try {
    skillList = await invoke<Skill[]>("skills_list");
  } catch {
    skillList = [];
  }
  return skillList;
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Skills the message names, no menu needed: "/name" anywhere. Only with the slash: a bare word
// ("review", "loop", "goal") matched skill names in normal sentences and pasted their whole text
// (up to ~9k tokens) into the conversation for good. Not inside a path ("src/caveman.rs").
export function namedSkills(text: string) {
  return skillList
    .filter(
      (sk) =>
        sk.name.length >= 3 &&
        new RegExp(`(?:^|[\\s"'(\\[{,;!?])/${escapeRe(sk.name)}(?=$|[\\s"')\\]},;:!?]|\\.(?!\\w))`, "i").test(text),
    )
    .map((sk) => sk.name);
}

// At send time, so the agent gets the file as it is then. Too-big ones were warned about and stay out.
async function readMentions(dir: string | null, list: Mention[]) {
  return Promise.all(
    list
      .filter((m) => !m.big)
      .map(async (m) => ({
        name: m.path,
        mime: "text/plain",
        data_base64: await invoke<string>("ws_read", { dir, path: m.path }),
      })),
  );
}

export const attachError = (key: number, msg: string) => signal(key, "attachError", msg);

// ---------- Sending
// A view that turns the typed message into something else (a team lead's goal becomes a plan,
// state/team.ts) says so here; registered from outside to keep this module free of it.
let intercept: ((key: number) => boolean) | null = null;
export const setSendIntercept = (f: (key: number) => boolean) => {
  intercept = f;
};

export async function send(key: number, queued?: string) {
  const p = getPane(key);
  if (!p) return;
  if (queued === undefined && intercept?.(key)) return;
  const text = queued ?? p.draft.trim();
  if (!text && !(queued === undefined && (p.attached.length || p.mentions.length))) return;
  loadHighlight(); // here long before the reply closes its first block of code
  // The CLIs run with slash commands off (lean setup) and headless has no /clear anyway:
  // Claude Code's /clear is "start over, keep the old session in history", which is newChat.
  if (queued === undefined && /^\/clear$/i.test(text)) {
    // Emptied first, under the chat it was typed in: otherwise the saved draft brings it back.
    setPane(key, { draft: "" });
    return newChat(key);
  }
  // Said before anything changes, so the draft stays. A busy chat queues as always.
  if (queued === undefined && !getEntry(p.conv)?.busy) {
    const agent = paneAgent(p);
    const block = sendBlock(agents.getState(), agent, pickedAccount(p, agent));
    if (block) {
      refreshStatus(true); // a login made a moment ago is seen on the next try
      const why = block === "missing" ? t.agents.isNotInstalled : t.agents.notConnected;
      return attachError(key, why({ name: AGENT_NAMES[agent] }));
    }
  }
  if (queued === undefined && !p.chatting && p.mode === "chat" && !p.making && p.alsoAsk.length) askOthers(key);
  const live = getEntry(p.conv);
  if (live?.busy) {
    if (queued === undefined && (p.skills.length || p.mentions.length)) return attachError(key, t.app.waitSkills);
    // Only text waits in the queue; files stay in the tray until the reply ends.
    if (!text) return attachError(key, t.app.waitAttach);
    putEntry({ ...live, queue: [...live.queue, text] });
    setPane(key, { draft: "" });
    return;
  }
  // The first message of a Código conversation needs a folder; asking for it is the picker.
  if (p.mode === "code" && !p.chatting && !p.project) return signal(key, "pickProject");
  // A bot sends its text again and again: files picked for one message would be missing in the rest.
  if (p.making && (p.attached.length || p.mentions.length || p.skills.length)) return attachError(key, t.bots.textOnly);
  const born = p.making && !p.openId ? bornBot(key, text) : null;
  const agent = paneAgent(p);
  const files = queued === undefined ? p.attached : [];
  const skills = queued === undefined ? [...p.skills] : [];
  for (const name of namedSkills(text)) if (!skills.includes(name)) skills.push(name);
  const ments = queued === undefined ? p.mentions : [];
  setPane(key, {
    convAgent: agent,
    chatting: true,
    ...(queued === undefined ? { draft: "", attached: [], skills: [], mentions: [] } : {}),
  });
  const shown: FileChip[] = [
    ...files,
    ...ments.filter((m) => !m.big).map((m) => ({ name: m.path, size: m.size, kind: "text" })),
  ];
  const base = live ?? newEntry(p.conv, agent, p.openId);
  const planned = agent === "claude" && p.mode === "code" && p.planning;
  putEntry(
    beginReply({ ...base, agent, planned, stopping: false, items: [...base.items, userItem(text, shown, skills)] }),
  );
  const { model, opts } = picks(p, agent);
  const attachments = files.map(({ name, mime, data }) => ({ name, mime, data_base64: data }));
  const conv = p.conv;
  const mineId = p.openId; // read now: the user may open another conversation while mentions load
  // Only the first message of a conversation makes the worktree.
  const code =
    p.mode === "code" && p.project && !p.openId
      ? { project: p.project.path, worktree: p.worktree && p.project.git && !born }
      : null;
  const run = readMentions(p.dir, ments)
    .then((extra) => {
      const args = {
        conv,
        id: mineId,
        agent,
        text: born ? botPrompt(text, "") : text,
        model,
        opts: { ...opts, skills, attachments: [...attachments, ...extra], code, role: p.role },
      };
      // An untrusted folder is refused before anything runs; once the user trusts it, it goes again.
      return invoke<string>("send", args).catch(async (e) => {
        const err = String(e);
        if (!err.startsWith(UNTRUSTED)) throw e;
        if (!(await ensureTrust(err.slice(UNTRUSTED.length)))) throw t.code.untrusted;
        return invoke<string>("send", args);
      });
    })
    .then((id) => {
      updateEntry(conv, (e) => ({ ...e, id }));
      if (born) bornStarted(born, id);
      const now = getPane(key);
      savePlan(id, now?.conv === conv ? now.planning : planned, planned);
      if (now?.conv !== conv) return; // the user moved on; it runs in the background now
      setPane(key, { openId: id });
      // Its terminals follow; called here, since pane keys only grow and a listener per key would not.
      rekeyTerms(`draft-${key}`, String(id));
      syncTitle(key);
      // A worktree is made on the first message; the panel needs to read from it.
      if (now.mode === "code") {
        invoke<string | null>("ws_dir", { id }).then((d) => {
          if (d && getPane(key)?.conv === conv) setPane(key, { dir: d });
        });
      }
    })
    .catch((e) => {
      if (born) bornFailed(born, key, conv);
      failTurn(conv, String(e));
    });
  sending[conv] = run;
  await run;
}

/** A send that failed before the agent answered: the turn ends with the error. */
export function failTurn(conv: number, error: string) {
  const e = getEntry(conv);
  if (!e) return;
  const next = finishTurn(e, error);
  putEntry(next);
  turnEnded(next, { kind: "error", message: error }, false);
}

// The first message also goes to the agents picked in "Ask more agents", each in a new pane to the
// right, before this pane sends its own. Each is a normal turn of its agent: nothing is shared.
function askOthers(key: number) {
  const p = getPane(key);
  if (!p) return;
  const made: number[] = [];
  let at = key;
  for (const agent of p.alsoAsk) {
    const k = splitPane(at, "row", "after");
    if (k === null) break; // the window is full: the rest are skipped, splitPane said so
    setPane(k, { agent, mode: "chat", draft: p.draft, attached: [...p.attached], skills: [...p.skills] });
    made.push(k);
    at = k;
  }
  // Equal columns: each split took half of the last one, which left the first answer at 50%.
  made.forEach((k, i) => {
    const node = parentOf(k)?.up;
    if (node && !("leaf" in node)) node.ratio = 1 / (made.length + 1 - i);
  });
  if (made.length) layout.setState({ tree: structuredClone(layout.getState().tree) });
  for (const k of made) void send(k);
  setPane(key, { alsoAsk: [] });
  focusPane(key, false);
}

export async function stopReply(key: number) {
  const p = getPane(key);
  if (!p) return;
  await stopConv(p.conv);
}
/** By conversation, so it reaches the agent also when no pane shows it any more. */
export async function stopConv(conv: number) {
  updateEntry(conv, (e) => ({ ...e, stopping: true }));
  // The stop must reach the agent after the prompt it stops, not before.
  await sending[conv];
  const id = getEntry(conv)?.id;
  if (id) invoke("cancel", { id });
}

// Cuts the turn short (thinking or writing) and sends the queue at once. Claude keeps what it had
// written in its context, as with any stop.
export function sendNow(key: number) {
  const p = getPane(key);
  const e = p && getEntry(p.conv);
  if (!p || !e?.busy) return;
  const text = p.draft.trim();
  const queue = text ? [...e.queue, text] : e.queue;
  if (text) setPane(key, { draft: "" });
  if (!queue.length) return;
  putEntry({ ...e, queue, sendingNow: true });
  stopReply(key);
}

// The queue goes back in front of whatever is already in the draft, never over it.
export function editQueue(key: number) {
  const p = getPane(key);
  const e = p && getEntry(p.conv);
  if (!p || !e) return;
  const draft = [...e.queue, p.draft].filter((x) => x.trim()).join("\n\n");
  putEntry({ ...e, queue: [] });
  setPane(key, { draft });
  signal(key, "caretEnd");
}

// What every conversation reports about its agent, whichever is on screen.
function shared(agent: Agent, ev: Record<string, unknown>) {
  if (ev.kind === "model") setOptions("models", agent, (ev.options as never) ?? []);
  else if (ev.kind === "effort") setOptions("efforts", agent, (ev.options as never) ?? []);
  else if (ev.kind === "usage") {
    // Each account has its own limits; they are kept per account.
    setUsage(agent, (ev.account as string) ?? "main", normWindows(ev.windows as Window[]));
  }
}

// Only when the window is in the background: in front, the reply itself is the notice.
function notifyDone(agent: Agent, text: string) {
  if (prefs.get("facet.notify") === "off" || document.hasFocus()) return;
  const body = text
    .replace(/[`*_#>~[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  notify(AGENT_NAMES[agent], body || t.app.replyReady);
}

// The turn stops until the user answers; with the window hidden in the tray nothing else says so.
function notifyPermission(e: Entry) {
  if (prefs.get("facet.notify") === "off" || document.hasFocus()) return;
  notify(AGENT_NAMES[e.agent], t.app.needsPermission);
}

function turnEnded(e: Entry, ev: Record<string, unknown>, stopped: boolean) {
  const pane = paneOfConv(e.conv);
  const error = ev.kind === "error";
  if (pane) {
    if (error || !stopped) signal(pane.key, error ? "mascotError" : "mascotHappy");
    signal(pane.key, "dockRefresh");
    refreshUsage(e.agent, pickedAccount(pane, e.agent)); // the turn just wrote fresh limits to the CLI's own log
  }
  if (!error && !stopped) notifyDone(e.agent, e.turnText);
  if (error && ev.auth) signal(-1, "auth", e.agent);
  const cur = getEntry(e.conv);
  if (!cur) return;
  const { queue, stopping, sendingNow } = cur;
  putEntry({ ...cur, stopping: false, sendingNow: false, unread: !pane });
  if (!pane || !queue.length) return;
  // After a stop or a failure the user decides what happens to the queue; otherwise it goes.
  if (error || (stopping && !sendingNow)) editQueue(pane.key);
  else {
    updateEntry(e.conv, (x) => ({ ...x, queue: [] }));
    send(pane.key, queue.join("\n\n"));
  }
}

setChatHooks({
  shared,
  delta: (e) => {
    const pane = paneOfConv(e.conv);
    if (pane) signal(pane.key, "mascotRead");
  },
  turnEnd: (e, ev, stopped) => turnEnded(e, ev, stopped),
  permission: notifyPermission,
  tool: (e, ev) => {
    const pane = paneOfConv(e.conv);
    if (pane && (ev.status === "done" || ev.status === "failed")) signal(pane.key, "dockRefresh");
    if (pane) signal(pane.key, ev.status === "running" || ev.status === "pending" ? "mascotWork" : "mascotRead");
  },
});

// ---------- Titles
export async function syncTitle(key: number) {
  const id = getPane(key)?.openId;
  if (!id) return setPane(key, { title: null });
  const hit = ui.getState().convs.find((c) => c.id === id);
  if (hit) return setPane(key, { title: hit.title });
  // A search can hide the open conversation from the list.
  try {
    const { conv } = await invoke<{ conv: { title: string } }>("conv_get", { id });
    if (getPane(key)?.openId === id) setPane(key, { title: conv.title });
  } catch {
    /* deleted meanwhile */
  }
}

// ---------- Leaving, opening, new chat
/** The chat on screen is replaced: if it is answering it keeps running in the background. */
function leave(key: number) {
  const p = getPane(key);
  if (!p) return;
  const e = getEntry(p.conv);
  if (e && !e.busy && !e.queue.length && !shownElsewhere(p.conv, key)) dropEntry(p.conv);
  if (!p.openId) signal(-1, "termDrop", `draft-${key}`); // a new chat never inherits the last one's shell
}

export function newChat(key: number) {
  const p = getPane(key);
  if (!p) return;
  uncover(key);
  leave(key);
  if (key === 0) ui.setState({ settings: false });
  setPane(key, {
    conv: nextConv(),
    openId: null,
    convAgent: null,
    role: null,
    fixedModel: null,
    chatting: false,
    title: null,
    mode: lastMode(),
    planning: false,
    worktree: false,
    locked: null,
    dir: p.project?.path ?? null,
    accountPick: {}, // a new conversation: the active account
    draft: savedDraft(null),
    attached: [],
    skills: [],
    mentions: [],
    making: null,
    bot: null,
  });
  signal(key, "focusDraft");
}

type ConvRow = {
  id: string;
  title: string;
  agent: Agent;
  model?: string | null;
  account?: string | null;
  mode?: string;
  project?: string | null;
  worktree?: string | null;
  branch?: string | null;
  fixedModel?: string | null;
};
type Message = {
  id: number;
  role: "user" | "agent" | "error";
  content: string;
  attachments?: FileChip[];
  skills?: string[];
  usage?: Usage | null;
};
type Live = { busy: boolean; text: string; perms: Record<string, unknown>[]; remote: string | null };

function historyItems(messages: Message[]): Item[] {
  const items: Item[] = [];
  let lastReply: (Item & { k: "assistant" }) | null = null; // an error right after a reply belongs under it
  for (const m of messages) {
    if (m.role === "user") {
      items.push({ ...userItem(m.content, m.attachments ?? [], m.skills ?? []), restored: true } as Item);
      lastReply = null;
    } else if (m.role === "agent") {
      lastReply = { ...assistantItem(m.content), usage: m.usage, restored: true };
      items.push(lastReply);
    } else {
      if (lastReply) {
        const at = items.indexOf(lastReply);
        items[at] = { ...lastReply, error: m.content };
      } else items.push({ ...assistantItem(""), error: m.content, restored: true });
      lastReply = null;
    }
  }
  return items;
}

/** Opens `id` in pane `key`, or brings forward the pane that already shows it: two views of one
 * conversation would fight over its events. */
export async function openConv(key: number, id: string) {
  setUnread(id, false);
  const shown = paneOf(id);
  if (shown !== null) {
    if (shown === 0) ui.setState({ settings: false });
    uncover(shown);
    focusPane(shown);
    return;
  }
  const p = getPane(key);
  if (!p) return;
  focusPane(key);
  const live = Object.values(chats.getState().entries).find((e) => e.id === id);
  // This view's number for the conversation: the one its events already carry, or a fresh one.
  // Rust tags a turn still running with it from now on.
  const target = live ? live.conv : nextConv();
  let data: { conv: ConvRow; messages: Message[]; totals: Usage | null };
  let state: Live;
  try {
    const colours = loadHighlight(); // alongside the two calls, so it adds no wait of its own
    state = await invoke<Live>("conv_open", { id, conv: target });
    data = await invoke("conv_get", { id });
    await colours;
  } catch {
    loadConvs(); // gone since the list was drawn
    return;
  }
  if (key === 0) ui.setState({ settings: false });
  uncover(key);
  leave(key);
  const c = data.conv;
  // The agent is fixed per conversation, and so is the model it was last using.
  prefs.set(`facet.model.${c.agent}`, c.model ?? "");
  bumpPicks();
  const code = c.mode === "code";
  setPane(key, (cur) => ({
    conv: target,
    openId: id,
    convAgent: c.agent,
    agent: c.agent,
    chatting: true,
    title: c.title,
    accountPick: { [c.agent]: c.account ?? "main" },
    fixedModel: c.fixedModel ?? null,
    draft: savedDraft(id),
    attached: [],
    skills: [],
    mentions: [],
    making: null,
    bot: null,
    // An opened conversation: its mode and folder show, and nothing can be changed.
    mode: code ? "code" : "chat",
    locked: code && c.project ? { project: c.project } : null,
    project: code && c.project ? { path: c.project, name: baseName(c.project), git: !!c.worktree } : cur.project,
    dir: code ? (c.worktree ?? c.project ?? null) : null,
    planning: id in plans(),
    worktree: false,
  }));
  prefs.set("facet.agent", c.agent);
  let entry: Entry;
  if (live) {
    entry = { ...live, unread: false, totals: data.totals ?? live.totals, remoteUrl: state.remote ?? null };
  } else {
    entry = {
      ...newEntry(target, c.agent, id),
      items: historyItems(data.messages),
      planned: plans()[id] ?? false,
      totals: data.totals,
      context: ctxById.get(id) ?? null,
      remoteUrl: state.remote ?? null,
    };
  }
  entry = { ...entry, model: null, effortReal: null };
  // Rust's view of the turn wins: it is current even when this window never saw the turn start
  // (a turn from claude.ai over Remote Control) or saw it end.
  if (state.busy && !entry.busy) {
    entry = beginReply(entry, state.text);
    putEntry(entry);
    replay(state.perms.map((perm) => ({ ...perm, conv: target }) as ChatEvent));
    entry = getEntry(target) ?? entry;
  } else putEntry(entry);
  if (!entry.busy && entry.queue.length) {
    const text = entry.queue.join("\n\n");
    putEntry({ ...entry, queue: [] });
    send(key, text);
  }
  signal(key, "scrollBottom");
  signal(key, "focusDraft");
  if (c.agent === "claude") loadClaudeCatalog(pickedAccount(getPane(key), "claude"));
}

// ---------- Redo, edit and rewind
// Regenerate and edit both redo the last turn: the history from the last user message on is
// dropped (Rust resumes the agent's session at the reply before it while that is still cached,
// or restarts it from the chat's text: see Store::truncate) and the text is sent again.
let redoing = false;
export async function redo(key: number, newText?: string) {
  const p = getPane(key);
  const id = p?.openId;
  if (!p || !id || getEntry(p.conv)?.busy || redoing) return;
  redoing = true;
  try {
    const { messages } = await invoke<{ messages: Message[] }>("conv_get", { id });
    const last = messages.findLast((m) => m.role === "user");
    if (!last) return;
    await invoke("conv_truncate", { id, from: last.id });
    if (getPane(key)?.openId !== id) return;
    updateEntry(p.conv, (e) => {
      const at = e.items.findLastIndex((it) => it.k === "user");
      return at < 0 ? e : { ...e, items: e.items.slice(0, at) };
    });
    signal(key, "focusDraft"); // the button that asked went away with its message
    send(key, newText ?? last.content);
  } catch (e) {
    toast(t.app.redoFailed({ error: e }));
  } finally {
    redoing = false;
  }
}

// "Rewind here": the turn and what came after go, the files return to how they were before it
// (Código mode), and the message goes back to the box to edit.
export async function rewind(key: number, itemKey: number) {
  const p = getPane(key);
  const id = p?.openId;
  const e = p && getEntry(p.conv);
  if (!p || !id || !e || e.busy || redoing) return;
  redoing = true;
  try {
    const users = e.items.filter((it) => it.k === "user");
    const index = users.findIndex((it) => it.key === itemKey);
    const { messages } = await invoke<{ messages: Message[] }>("conv_get", { id });
    const target = messages.filter((m) => m.role === "user")[index];
    if (!target) return;
    const done = await invoke<{ files: boolean; resumed: boolean }>("conv_rewind", { id, from: target.id });
    if (getPane(key)?.openId !== id) return;
    updateEntry(p.conv, (x) => {
      const at = x.items.findIndex((it) => it.key === itemKey);
      return at < 0 ? x : { ...x, planned: false, items: x.items.slice(0, at) };
    });
    savePlan(id, p.planning, false);
    setPane(key, { draft: target.content });
    signal(key, "focusDraft");
    invoke<{ totals: Usage | null }>("conv_get", { id }).then((d) => {
      if (getPane(key)?.openId === id) updateEntry(p.conv, (x) => ({ ...x, totals: d.totals }));
    });
    addNotice(
      key,
      done.files
        ? done.resumed
          ? t.app.rewoundFilesKept
          : t.app.rewoundFiles
        : done.resumed
          ? t.app.rewoundKept
          : t.app.rewound,
    );
    signal(key, "dockRefresh");
  } catch (err) {
    toast(t.app.rewindFailed({ error: err }));
  } finally {
    redoing = false;
  }
}

// ---------- Accounts
/** The vial and the status describe one account. In a conversation already under way the next
 * send moves it (Rust catches the new session up). */
export function pickAccount(key: number, agent: Agent, id: string) {
  setPane(key, (p) => ({ accountPick: { ...p.accountPick, [agent]: id } }));
  prefs.set(`facet.account.${agent}`, id);
  invoke("account_use", { agent, id }).catch(() => {}); // also the default for new conversations
  forgetUsageFetch(agent, id);
  refreshUsage(agent, id);
  signal(-1, "statusRefresh");
  if (agent === "claude") loadClaudeCatalog(id);
}

/** Split view: the other panes move to the account too, each on its next message. */
export function pickAccountEverywhere(agent: Agent, id: string) {
  for (const k of Object.keys(layout.getState().panes)) pickAccount(Number(k), agent, id);
  const name = catalog.getState().accounts[agent].find((a) => a.id === id)?.label ?? id;
  toast(t.app.accountEverywhereDone({ name }));
}

// ---------- Title bar menu: export, Remote Control, hand off
export async function exportConv(id: string) {
  try {
    toast(t.app.savedTo({ path: await invoke<string>("conv_export", { id }) }));
  } catch (e) {
    toast(t.app.exportFailed({ error: e }));
  }
}

// Remote Control (src/claude.rs `set_remote`): the Claude app or claude.ai continue this chat in
// the same Claude process, so a turn from there costs what one sent here does.
export async function toggleRemote(key: number) {
  const p = getPane(key);
  if (!p?.openId) return;
  const e = getEntry(p.conv) ?? newEntry(p.conv, "claude", p.openId);
  if (!getEntry(p.conv)) putEntry(e);
  const on = !e.remoteUrl;
  const conv = p.conv;
  try {
    const { model, opts } = picks(p, "claude");
    const url = await invoke<string | null>("remote_control", {
      conv,
      id: p.openId,
      on,
      name: p.title || "Facet",
      model,
      opts,
    });
    if (getPane(key)?.conv !== conv) return;
    updateEntry(conv, (x) => ({ ...x, remoteUrl: url ?? null }));
    if (!url) return addNotice(key, t.app.remoteEnded);
    await copyText(url);
    addNotice(key, t.app.remoteLinked({ url }));
  } catch (err) {
    toast(t.app.remoteFailed({ error: err }));
  }
}

// A copy of the chat for another agent (src/store.rs `handoff`); the original stays as it was.
/** Continues the open chat in a new one from reply `itemKey`: everything up to the next question.
 * The new chat sends that history once, shortened, like a handoff; the original stays as it is. */
export async function branch(key: number, itemKey: number) {
  const p = getPane(key);
  const id = p?.openId;
  const e = p && getEntry(p.conv);
  if (!p || !id || !e || e.busy) return;
  try {
    const at = e.items.findIndex((it) => it.key === itemKey);
    // Which question this reply answers, counted from the top: the database knows it by that order.
    const asked = e.items.slice(0, at + 1).filter((it) => it.k === "user").length;
    const { messages } = await invoke<{ messages: Message[] }>("conv_get", { id });
    const next = messages.filter((m) => m.role === "user")[asked];
    const fresh = await invoke<string>("conv_branch", { id, before: next?.id ?? null });
    await openConv(key, fresh);
    if (p.planning) setPlanning(key, true);
    addNotice(key, t.app.branched);
  } catch (err) {
    toast(t.app.branchFailed({ error: err }));
  }
}

export async function handoff(key: number, id: string, agent: Agent) {
  const name = AGENT_NAMES[agent];
  try {
    await openConv(key, await invoke<string>("conv_handoff", { id, agent }));
    addNotice(key, t.app.handedOff({ agent: name }));
  } catch (e) {
    toast(t.app.handoffFailed({ agent: name, error: e }));
  }
}

export async function deleteConv(id: string) {
  // Leave first: the live session must stop writing into a row that is about to go.
  const shown = paneOf(id);
  if (shown !== null) newChat(shown);
  signal(-1, "convGone", id); // a team may be waiting for it
  for (const e of Object.values(chats.getState().entries)) if (e.id === id) dropEntry(e.conv);
  signal(-1, "termDrop", id);
  // A dirty worktree stops the delete; the reason is shown and the row comes back.
  try {
    await invoke("conv_delete", { id });
    savePlan(id, false, false);
    setUnread(id, false);
    dropDraft(id); // only once it's really gone: a refused delete brings the row, and its draft, back
  } catch (e) {
    toast(String(e));
    loadConvs();
  }
}

export async function removeWorktree(id: string) {
  const shown = paneOf(id);
  try {
    await invoke("worktree_remove", { id });
    if (shown !== null) addNotice(shown, t.code.worktreeRemoved);
  } catch (e) {
    if (shown !== null) addNotice(shown, String(e));
    else toast(String(e));
  }
}

// ---------- Panes
export function focusPane(key: number, moveFocus = true) {
  if (!getPane(key)) return;
  // `focused` is where the sidebar and the shortcuts act: only a pane on the split can be it. A
  // team member's pane (state/team.ts) takes the keyboard, not that role, or Ctrl+N would wipe it.
  if (leaves().includes(key)) layout.setState({ focused: key });
  if (moveFocus) signal(key, "focusDraft");
}

export const currentAgentOf = (key: number) => {
  const p = getPane(key);
  return p ? paneAgent(p) : "claude";
};

export function setAgent(key: number, agent: Agent) {
  const p = getPane(key);
  if (!p || p.chatting) return;
  setPane(key, { agent });
  prefs.set("facet.agent", agent);
  bumpPicks();
}

/** The agent's model and effort lists, for an agent never seen before. */
export const fetchOfferFor = (key: number, agent: Agent) => {
  const p = getPane(key);
  if (p) fetchOffer(agent, pickedAccount(p, agent));
};

// Rust names a chat after its first message and says so with "conversations": the panes showing
// it pick the new title up from the list.
ui.subscribe((s, prev) => {
  if (s.convs === prev.convs) return;
  for (const p of Object.values(layout.getState().panes)) {
    const hit = p.openId ? s.convs.find((c) => c.id === p.openId) : undefined;
    if (hit && hit.title !== p.title) setPane(p.key, { title: hit.title });
  }
});
