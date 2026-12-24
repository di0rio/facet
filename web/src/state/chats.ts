// Every conversation the window knows, running or on screen, keyed by its view number (`conv`).
// Rust tags each chat event with that number and the conversation's id (src/chat.rs `Tagged`);
// `listen("chat")` lives here, outside React, so a pane that is hidden or showing another chat
// never misses its events. Events are applied in batches, at most once per frame: deltas arrive
// faster than the screen can draw them.
import { createStore } from "zustand/vanilla";
import type { Agent } from "../lib/agents";
import { listen } from "../lib/api";
import { backendError } from "../lib/errors";
import { t } from "../lib/i18n";

export type Usage = { tokensIn: number; cacheWrite: number; cacheRead: number; tokensOut: number };
export type FileChip = { name: string; size: number; kind: string; mime?: string; data?: string };
export type PermOption = { id: string; kind: string; name: string };
export type Diff = { path: string; old: string; new: string; line?: number | null };

export type Item =
  | { k: "user"; key: number; text: string; files: FileChip[]; skills: string[]; restored?: boolean }
  | {
      k: "assistant";
      key: number;
      text: string;
      streaming: boolean;
      usage?: Usage | null;
      error?: string;
      restored?: boolean;
    }
  | { k: "notice"; key: number; text: string }
  | {
      k: "tool";
      key: number;
      id: string;
      title: string;
      tool: string;
      status?: string;
      output?: string;
      image?: string;
      lines?: [number, number]; // [added, removed] by an edit
      start?: number;
      end?: number;
    }
  | {
      k: "perm";
      key: number;
      id: string;
      title: string;
      tool?: string;
      detail?: string;
      diff?: Diff;
      options: PermOption[];
      agent: Agent;
      settled?: { label: string; ok: boolean | null };
    }
  | {
      k: "agent";
      key: number;
      id: string;
      title: string;
      role: string;
      background?: boolean;
      activity?: string;
      tokens?: number;
      tools?: number;
      status: "running" | "done" | "stopped" | "failed";
      start: number;
      end?: number;
    }
  | { k: "think"; key: number; text: string; from: number; done: boolean; secs?: number };

export type PlanStep = { text: string; status: "pending" | "running" | "done" };

export type Context = { id?: string; used: number; size: number; at?: number };

export type Entry = {
  conv: number;
  id: string | null;
  agent: Agent;
  items: Item[];
  busy: boolean;
  /** Key of the assistant item the turn streams into. */
  reply: number | null;
  /** Everything the turn wrote, across tool rows: the notification's text. */
  turnText: string;
  think: number | null;
  stopping: boolean;
  sendingNow: boolean;
  queue: string[];
  /** The agent's task list, while the turn runs. */
  plan: PlanStep[];
  /** The last turn was sent in plan mode: its reply is a plan to approve. */
  planned: boolean;
  remoteUrl: string | null;
  totals: Usage | null;
  context: Context | null;
  /** What the agent says it is really running, until a pick replaces it. */
  model: { name: string; value: string } | null;
  effortReal: string | null;
  spin: { from: number } | null;
  /** The turn ended while no pane showed it. */
  unread: boolean;
};

export type ChatEvent = { conv: number; id: string; kind: string; [k: string]: unknown };

export const chats = createStore<{ entries: Record<number, Entry> }>(() => ({ entries: {} }));

let itemSeq = 0;
const nextKey = () => ++itemSeq;
let convSeq = 0;
export const nextConv = () => ++convSeq;

export const ctxById = new Map<string, Context>();

export function newEntry(conv: number, agent: Agent, id: string | null = null): Entry {
  return {
    conv,
    id,
    agent,
    items: [],
    busy: false,
    reply: null,
    turnText: "",
    think: null,
    stopping: false,
    sendingNow: false,
    queue: [],
    plan: [],
    planned: false,
    remoteUrl: null,
    totals: null,
    context: null,
    model: null,
    effortReal: null,
    spin: null,
    unread: false,
  };
}

export const getEntry = (conv: number): Entry | undefined => chats.getState().entries[conv];

export function putEntry(e: Entry) {
  chats.setState((s) => ({ entries: { ...s.entries, [e.conv]: e } }));
}

export function updateEntry(conv: number, f: (e: Entry) => Entry | undefined) {
  const e = getEntry(conv);
  if (!e) return;
  const next = f(e);
  if (next && next !== e) putEntry(next);
}

export function dropEntry(conv: number) {
  chats.setState((s) => {
    const { [conv]: _, ...rest } = s.entries;
    return { entries: rest };
  });
}

export const entryOfId = (id: string) => Object.values(chats.getState().entries).find((e) => e.id === id);

// ---------- Items

export const userItem = (text: string, files: FileChip[] = [], skills: string[] = []): Item => ({
  k: "user",
  key: nextKey(),
  text,
  files,
  skills,
});
export const assistantItem = (text = "", streaming = false): Item & { k: "assistant" } => ({
  k: "assistant",
  key: nextKey(),
  text,
  streaming,
});
export const noticeItem = (text: string): Item => ({ k: "notice", key: nextKey(), text });

const setItem = (e: Entry, key: number, f: (it: Item) => Item): Entry => ({
  ...e,
  items: e.items.map((it) => (it.key === key ? f(it) : it)),
});

/** A muted line, above the reply being streamed when there is one (it arrives before the text). */
export function withNotice(e: Entry, text: string): Entry {
  const note = noticeItem(text);
  const at = e.reply === null ? -1 : e.items.findIndex((it) => it.key === e.reply);
  const items = [...e.items];
  if (at < 0) items.push(note);
  else items.splice(at, 0, note);
  return { ...e, items };
}

/** The reply bubble a turn streams into, whoever sent the message. */
export function beginReply(e: Entry, text = ""): Entry {
  const r = assistantItem(text, true);
  return {
    ...e,
    items: [...e.items, r],
    reply: r.key,
    turnText: text,
    think: null,
    busy: true,
    unread: false,
    spin: { from: Date.now() },
  };
}

// A block goes where the agent was in its reply: the text so far stays above it, and what the
// agent says next streams into a new bubble below.
function insertBlock(e: Entry, block: Item): Entry {
  const items = [...e.items];
  const at = e.reply === null ? -1 : items.findIndex((it) => it.key === e.reply);
  if (at < 0) return { ...e, items: [...items, block] };
  const reply = items[at] as Item & { k: "assistant" };
  if (!reply.text) {
    items.splice(at, 0, block);
    return { ...e, items };
  }
  items[at] = { ...reply, streaming: false };
  const next = assistantItem("", true);
  items.push(block, next);
  return { ...e, items, reply: next.key };
}

function thinkEnd(e: Entry): Entry {
  if (e.think === null) return e;
  const th = e.items.find((it) => it.key === e.think);
  if (th?.k !== "think" || th.done) return e;
  const secs = Math.max(1, Math.round((Date.now() - th.from) / 1000));
  return setItem({ ...e, think: null }, th.key, (it) => ({ ...it, done: true, secs }) as Item);
}

function thinkDelta(e: Entry, text: string): Entry {
  if (e.reply === null) return e;
  const reply = e.items.find((it) => it.key === e.reply) as (Item & { k: "assistant" }) | undefined;
  const cur = e.think === null ? undefined : e.items.find((it) => it.key === e.think);
  if (cur?.k !== "think" || cur.done || reply?.text) {
    const block: Item = { k: "think", key: nextKey(), text, from: Date.now(), done: false };
    return { ...insertBlock(e, block), think: block.key };
  }
  return setItem(e, cur.key, (it) => ({ ...it, text: (it as { text: string }).text + text }) as Item);
}

const ICON_STATUS = (s: unknown) => (typeof s === "string" ? s : undefined);

function toolEvent(e: Entry, ev: ChatEvent): Entry {
  const id = String(ev.id_ ?? ev.toolId ?? "");
  let row = e.items.find((it) => it.k === "tool" && it.id === id);
  if (!row) {
    row = {
      k: "tool",
      key: nextKey(),
      id,
      title: (ev.title as string) ?? t.code.tool,
      tool: (ev.tool as string) ?? "other",
    };
    e = insertBlock(e, row);
  }
  const live = ev.status === "running" || ev.status === "pending";
  return setItem(e, row.key, (it) => {
    const r = it as Item & { k: "tool" };
    const next = { ...r };
    if (ev.title) next.title = ev.title as string;
    if (ev.tool) next.tool = ev.tool as string;
    if (ev.status) {
      next.status = ICON_STATUS(ev.status);
      if (live && next.start === undefined) next.start = Date.now();
      else if (!live && next.start !== undefined && next.end === undefined) next.end = Date.now();
    }
    if (ev.output) next.output = ev.output as string;
    if (ev.image) next.image = ev.image as string;
    if (ev.lines) next.lines = ev.lines as [number, number];
    return next;
  });
}

const SETUP_TITLE: Record<string, string> = {
  running: t.code.setupRunning,
  done: t.code.setupDone,
  failed: t.code.setupFailed,
};
function setupEvent(e: Entry, ev: ChatEvent): Entry {
  let row = e.items.find((it) => it.k === "tool" && it.id === "setup");
  if (!row) {
    row = { k: "tool", key: nextKey(), id: "setup", title: SETUP_TITLE.running, tool: "execute" };
    e = insertBlock(e, row);
  }
  return setItem(e, row.key, (it) => {
    const r = { ...(it as Item & { k: "tool" }) };
    if (ev.status) {
      r.status = ev.status as string;
      r.title = SETUP_TITLE[ev.status as string] ?? SETUP_TITLE.running;
    }
    if (ev.text) r.output = ((r.output ?? "") + (ev.text as string)).slice(-8000);
    return r;
  });
}

function agentEvent(e: Entry, ev: ChatEvent): Entry {
  const id = String(ev.id_ ?? "");
  let card = e.items.find((it) => it.k === "agent" && it.id === id);
  if (!card) {
    if (!ev.title) return e; // progress of a task this view never saw start (a shell task)
    card = {
      k: "agent",
      key: nextKey(),
      id,
      title: ev.title as string,
      role: (ev.role as string) ?? "agent",
      status: "running",
      start: Date.now() - ((ev.ms as number) ?? 0),
    };
    e = insertBlock(e, card);
  }
  return setItem(e, card.key, (it) => {
    const a = { ...(it as Item & { k: "agent" }) };
    for (const f of ["activity", "tokens", "tools", "background"] as const) {
      if (ev[f] != null) (a as Record<string, unknown>)[f] = ev[f];
    }
    if (ev.ms != null && a.end === undefined) a.start = Date.now() - (ev.ms as number);
    const status = ev.status as string | undefined;
    if (status) {
      // "stopped": Facet ended the process it lived in (`/compact`, a restart), not a failure.
      a.status =
        status === "running"
          ? "running"
          : status === "completed"
            ? "done"
            : status === "stopped"
              ? "stopped"
              : "failed";
    }
    if (a.status !== "running" && a.end === undefined) a.end = Date.now();
    return a;
  });
}

function permissionEvent(e: Entry, ev: ChatEvent): Entry {
  const card: Item = {
    k: "perm",
    key: nextKey(),
    id: String(ev.id_ ?? ""),
    title: (ev.title as string) ?? "",
    tool: ev.tool as string | undefined,
    detail: ev.detail as string | undefined,
    diff: ev.diff as Diff | undefined,
    options: (ev.options as PermOption[]) ?? [],
    agent: e.agent,
  };
  return insertBlock(e, card);
}

/** The turn ended (or was stopped) with questions open: the agent is not waiting any more. Tools
 * still running then never get their end: they show as stopped with the time they had. */
export function expire(e: Entry): Entry {
  const now = Date.now();
  return {
    ...e,
    items: e.items.map((it) => {
      if (it.k === "perm" && !it.settled) return { ...it, settled: { label: t.code.noAnswer, ok: null } };
      if (it.k === "tool" && it.start !== undefined && it.end === undefined)
        return { ...it, end: now, status: "stopped" };
      return it;
    }),
  };
}

export function settlePerm(conv: number, key: number, label: string, ok: boolean | null) {
  updateEntry(conv, (e) => setItem(e, key, (it) => ({ ...it, settled: { label, ok } }) as Item));
}

const sumUsage = (a: Usage | null, b: Usage): Usage => ({
  tokensIn: (a?.tokensIn ?? 0) + b.tokensIn,
  cacheWrite: (a?.cacheWrite ?? 0) + b.cacheWrite,
  cacheRead: (a?.cacheRead ?? 0) + b.cacheRead,
  tokensOut: (a?.tokensOut ?? 0) + b.tokensOut,
});

/** The turn is over: the reply stops streaming, its usage and error land on it. */
export function finishTurn(e: Entry, error: string | null, usage?: Usage | null): Entry {
  e = thinkEnd(e);
  if (e.reply !== null) {
    const key = e.reply;
    const reply = e.items.find((it) => it.key === key) as (Item & { k: "assistant" }) | undefined;
    if (reply) {
      if (!reply.text && !error)
        e = { ...e, items: e.items.filter((it) => it.key !== key) }; // stopped before any text came
      else {
        e = setItem(
          e,
          key,
          (it) =>
            ({
              ...it,
              streaming: false,
              usage: usage && reply.text ? usage : undefined,
              error: error ?? undefined,
            }) as Item,
        );
        if (usage && reply.text) e = { ...e, totals: sumUsage(e.totals, usage) };
      }
    }
  }
  return expire({ ...e, reply: null, think: null, busy: false, spin: null, plan: [] });
}

// ---------- Event batching

type Hooks = {
  /** Model, effort and usage reports, which also concern the composer and the usage bar. */
  shared(agent: Agent, ev: ChatEvent): void;
  /** The turn ended, in or out of view: notification, mascot, queue. */
  turnEnd(e: Entry, ev: ChatEvent, stopped: boolean): void;
  /** Text came in: the agent is writing, not running a tool. */
  delta(e: Entry): void;
  tool(e: Entry, ev: ChatEvent): void;
  /** The agent waits on the user: worth a notification when the window is away. */
  permission(e: Entry): void;
};
let hooks: Hooks | null = null;
export const setChatHooks = (h: Hooks) => {
  hooks = h;
};

function apply(e: Entry, ev: ChatEvent, after: (() => void)[]): Entry {
  if (e.id === null && ev.id) e = { ...e, id: ev.id };
  switch (ev.kind) {
    case "model":
      e = { ...e, model: { name: ev.name as string, value: ev.value as string } };
      after.push(() => hooks?.shared(e.agent, ev));
      return e;
    case "effort":
      e = { ...e, effortReal: ev.value as string };
      after.push(() => hooks?.shared(e.agent, ev));
      return e;
    case "usage":
      after.push(() => hooks?.shared(e.agent, ev));
      return e;
    case "delta": {
      const key = e.reply;
      if (key === null) return e;
      e = thinkEnd(e);
      const text = ev.text as string;
      e = setItem(e, key, (it) => ({ ...it, text: (it as { text: string }).text + text }) as Item);
      const next = { ...e, turnText: e.turnText + text };
      after.push(() => hooks?.delta(next));
      return next;
    }
    case "notice":
      return withNotice(e, backendError(ev.text as string));
    // A message typed in the Claude app or at claude.ai, over Remote Control.
    case "remoteturn":
      return beginReply({ ...e, items: [...e.items, userItem(ev.text as string)] });
    case "remote":
      return withNotice(
        { ...e, remoteUrl: (ev.url as string) ?? null },
        ev.url
          ? t.app.remoteRelinked({ url: ev.url })
          : ev.error
            ? t.app.remoteDropped({ error: backendError(ev.error as string) })
            : t.app.remoteEnded,
      );
    case "lightened":
      return withNotice(e, t.app.lightenedIdle({ k: Math.round((ev.used as number) / 1000) }));
    case "compacted":
      ctxById.delete(ev.id);
      return withNotice({ ...e, context: null }, t.app.compactedIdle({ k: Math.round((ev.used as number) / 1000) }));
    case "thinking":
      return thinkDelta(e, ev.text as string);
    case "context": {
      const c = { used: ev.used as number, size: ev.size as number, id: ev.id, at: Date.now() };
      if (ev.id) ctxById.set(ev.id, c);
      return { ...e, context: c };
    }
    case "tool": {
      const next = toolEvent(thinkEnd(e), ev);
      after.push(() => hooks?.tool(next, ev));
      return next;
    }
    case "agent":
      return agentEvent(thinkEnd(e), ev);
    case "plan":
      return { ...e, plan: ev.steps as PlanStep[] };
    case "setup":
      return setupEvent(e, ev);
    case "permission": {
      const next = permissionEvent(e, ev);
      after.push(() => hooks?.permission(next));
      return next;
    }
    case "done":
    case "error": {
      if (!e.busy && e.reply === null) return e;
      const stopped = e.stopping;
      const next = finishTurn(
        e,
        ev.kind === "error" ? (ev.message as string) : null,
        ev.kind === "done" ? (ev.usage as Usage | null) : undefined,
      );
      after.push(() => hooks?.turnEnd(next, ev, stopped));
      return next;
    }
  }
  return e;
}

let buffer: ChatEvent[] = [];
let scheduled = false;
function flush() {
  if (!scheduled) return;
  scheduled = false;
  const batch = buffer;
  buffer = [];
  const after: (() => void)[] = [];
  const entries = { ...chats.getState().entries };
  for (const ev of batch) {
    const e = entries[ev.conv];
    if (!e) continue; // a view that is gone for good
    entries[ev.conv] = apply(e, ev, after);
  }
  chats.setState({ entries });
  for (const f of after) f();
}

export function startChatEvents() {
  return listen<ChatEvent>("chat", (payload) => {
    // Tool, agent and permission events carry their own `id` (the tool's), which the serde
    // flatten puts over the conversation's: keep both apart.
    buffer.push(normalize(payload));
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(flush);
    // A minimized window gets no frames; the turn still has to end (notification, queue).
    setTimeout(flush, 250);
  });
}

// `Tagged` flattens the event into { conv, id, kind, ... }; tool, agent and permission events
// have an `id` of their own that replaces the conversation's. The conversation's id is the
// entry's, so the event's is moved aside.
function normalize(p: ChatEvent): ChatEvent {
  if (p.kind === "tool" || p.kind === "agent" || p.kind === "permission") {
    const e = getEntry(p.conv);
    return { ...p, id_: p.id, id: e?.id ?? "" };
  }
  return p;
}

/** Events that come from a reply instead of the stream (the permissions `conv_open` returns),
 * applied at once. */
export function replay(events: ChatEvent[]) {
  buffer.push(...events.map(normalize));
  scheduled = true;
  flush();
}
