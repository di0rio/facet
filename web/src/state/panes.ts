// Each pane of the split view shows one chat with its own composer, theme and side panel. Key 0
// is the first pane, which can never close. What a pane shows lives here so the title bar, the
// sidebar and the shortcuts can read and drive any pane, not only the one they sit in.
import { createStore } from "zustand/vanilla";
import { type Agent, isAgent } from "../lib/agents";
import { saveDrafts, savedDraft } from "../lib/drafts";
import type { BotShape } from "../lib/portrait";
import { prefs } from "../lib/storage";
import { nextConv } from "./chats";
import { ui } from "./ui";

export type Mode = "chat" | "code";
export type Project = { path: string; name: string; git: boolean };
export type Attachment = { name: string; mime: string; size: number; data: string; kind: string };
export type Mention = { path: string; size: number; big: boolean };
export type DockTab = "files" | "changes" | "term";

export type Pane = {
  key: number;
  /** The view number Rust tags this pane's events with (see state/chats.ts). */
  conv: number;
  openId: string | null;
  /** The agent picked for a new chat; an open chat's own agent wins (`convAgent`). */
  agent: Agent;
  convAgent: Agent | null;
  /** The custom Claude agent its first message starts (state/team.ts); the database keeps it after. */
  role: string | null;
  /** The model that agent asks for: no pick changes it. */
  fixedModel: string | null;
  chatting: boolean;
  title: string | null;
  mode: Mode;
  project: Project | null;
  /** Claude in Code mode plans instead of doing. Of this chat, unlike the permissions it goes back to. */
  planning: boolean;
  /** The box in the project menu, for a conversation not started yet. */
  worktree: boolean;
  /** The open conversation's folder, once it has one. */
  locked: { project: string } | null;
  /** Where the agent works: the chosen folder, or the conversation's worktree. */
  dir: string | null;
  /** Account picked in the menu, per agent (absent = the active one). */
  accountPick: Partial<Record<Agent, string>>;
  draft: string;
  attached: Attachment[];
  skills: string[];
  mentions: Mention[];
  dockWanted: boolean;
  dockTab: DockTab;
  /** Other agents the first message also goes to, each in a new pane (Chat only). */
  alsoAsk: Agent[];
  /** Set, the first message makes a bot (state/bots.ts). */
  making: { shape: BotShape } | null;
  /** The bot just made here, until the chat has an id and is found among its runs. */
  bot: string | null;
  /** The bot's panel, open on the right of its chat. */
  botPanel: boolean;
};

export type Tree = { leaf: number } | { dir: "row" | "col"; ratio: number; a: Tree; b: Tree };
export type Box = { x: number; y: number; w: number; h: number };

export const MAX_PANES = 4;

export const recents = (): Project[] => {
  const list = prefs.json<Project[]>("facet.projects", []);
  return Array.isArray(list) ? list.filter((p) => p && typeof p.path === "string") : [];
};
export const lastMode = (): Mode => (prefs.get("facet.mode") === "code" ? "code" : "chat");
const savedAgent = (): Agent => {
  const a = prefs.get("facet.agent");
  return isAgent(a) ? a : "claude";
};

export function freshPane(key: number, agent: Agent = savedAgent()): Pane {
  // After a restart Código opens on the last folder used, as the picker lists it first.
  const project = recents()[0] ?? null;
  return {
    key,
    conv: nextConv(),
    openId: null,
    agent,
    convAgent: null,
    role: null,
    fixedModel: null,
    chatting: false,
    title: null,
    mode: lastMode(),
    project,
    planning: false,
    worktree: false,
    locked: null,
    dir: project?.path ?? null,
    accountPick: {},
    draft: "",
    attached: [],
    skills: [],
    mentions: [],
    // It floats over the chat on narrow windows (see dock.css), so it does not start open there.
    // Nor over the whole sheet: the app opens on the message box.
    // Only the first pane remembers it: a new split pane opening a terminal of its own crowded it.
    dockWanted: key === 0 && prefs.get("facet.dock") === "open" && !ui.getState().dockWide && innerWidth > 860,
    dockTab: (prefs.get("facet.dockTab") as DockTab | null) ?? "files",
    alsoAsk: [],
    making: null,
    bot: null,
    botPanel: false,
  };
}

type State = { panes: Record<number, Pane>; tree: Tree; focused: number; nextKey: number };

export const layout = createStore<State>(() => ({
  // Only the window's first pane gets the unsent draft back; a split pane starts empty, or the
  // same text would sit in two composers and could go out twice.
  panes: { 0: { ...freshPane(0), draft: savedDraft(null) } },
  tree: { leaf: 0 },
  focused: 0,
  nextKey: 1,
}));

export const getPane = (key: number) => layout.getState().panes[key];
export function setPane(key: number, patch: Partial<Pane> | ((p: Pane) => Partial<Pane>)) {
  layout.setState((s) => {
    const p = s.panes[key];
    if (!p) return s;
    const next = typeof patch === "function" ? patch(p) : patch;
    return { panes: { ...s.panes, [key]: { ...p, ...next } } };
  });
}

export const leaves = (n: Tree = layout.getState().tree): number[] =>
  "leaf" in n ? [n.leaf] : [...leaves(n.a), ...leaves(n.b)];

export function parentOf(
  key: number,
  n: Tree = layout.getState().tree,
  up: Tree | null = null,
): { node: Tree; up: Tree | null } | null {
  if ("leaf" in n) return n.leaf === key ? { node: n, up } : null;
  return parentOf(key, n.a, n) ?? parentOf(key, n.b, n);
}

/** Whether an open side panel covers this pane's chat instead of standing beside it: the user's pick,
 * and only for a pane with the window to itself. */
export const coversChat = (key: number) => ui.getState().dockWide && key === 0 && "leaf" in layout.getState().tree;

/** Brings the chat back when a tab covers it: what is about to happen is in the chat. */
export const uncover = (key: number) => coversChat(key) && setPane(key, { dockWanted: false });

/** The agent a pane's chat runs: fixed once the chat started, else the pick. */
export const paneAgent = (p: Pane): Agent => p.convAgent ?? p.agent;

/** Which pane shows conversation `id`, if any. */
export function paneOf(id: string): number | null {
  // Only panes on screen: a team's panes live off the split (state/team.ts).
  const shown = new Set(leaves());
  for (const p of Object.values(layout.getState().panes)) if (p.openId === id && shown.has(p.key)) return p.key;
  return null;
}

/** A pane kept off the split, for a conversation another view shows (a team member's). */
export function addPane(patch: Partial<Pane>): number {
  const s = layout.getState();
  const k = s.nextKey;
  layout.setState({ nextKey: k + 1, panes: { ...s.panes, [k]: { ...freshPane(k), ...patch, key: k } } });
  return k;
}

// Only the split's panes: a team member's pane has no chat yet while its goal is typed, and
// would write over the "new chat" draft of the first pane.
const onTree = (s: State) =>
  Object.fromEntries(
    leaves(s.tree)
      .map((k) => [k, s.panes[k]])
      .filter(([, p]) => p),
  );
layout.subscribe((s, prev) => saveDrafts(onTree(s), onTree(prev)));

/** Whether the keyboard goes to this pane: a pane off the split is drawn only as the one on screen. */
export const hasKeys = (s: Pick<State, "focused" | "tree">, key: number) =>
  s.focused === key || !leaves(s.tree).includes(key);

/** Another pane shows the same conversation: a member's chat can be open in the split too. */
export const shownElsewhere = (conv: number, key: number) =>
  Object.values(layout.getState().panes).some((p) => p.conv === conv && p.key !== key);

/** Drops panes kept off the split (a finished team's members). */
export function dropPanes(keys: number[]) {
  layout.setState((s) => {
    const panes = { ...s.panes };
    for (const k of keys) delete panes[k];
    return { panes };
  });
}
