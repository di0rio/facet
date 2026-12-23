// Window-wide view state: the sidebar, the settings view, the conversation list, the toast.
import { createStore } from "zustand/vanilla";
import { invoke, listen } from "../lib/api";
import { prefs } from "../lib/storage";

export type Conv = {
  id: string;
  title: string;
  agent: string;
  updatedAt: number;
  project?: string | null;
  /** Its worktree's folder, while it exists. */
  worktree?: string | null;
  pinned?: boolean;
  archived?: boolean;
};

type State = {
  collapsed: boolean;
  settings: boolean;
  /** The settings section to open on (a card that sends the user to log in opens on Agents). */
  settingsAt?: string;
  searchOpen: boolean;
  query: string;
  /** The pane whose find bar (Ctrl+F) is open. */
  findPane: number | null;
  paletteOpen: boolean;
  /** Chats the user marked unread by hand; opening one clears its mark. */
  markedUnread: string[];
  convs: Conv[];
  convsLoaded: boolean;
  /** Folders with chats, the latest first. Kept apart from `convs`, which a search narrows. */
  projects: string[];
  /** The order the user dragged them into. */
  projectOrder: string[];
  /** The project the sidebar shows; null shows every chat. */
  scope: string | null;
  /** The side panel's tabs take the whole sheet instead of a column beside the chat. */
  dockWide: boolean;
  toast: { text: string; seq: number } | null;
};

export const ui = createStore<State>(() => ({
  collapsed: prefs.get("facet.sidebar") === "closed" || innerWidth < 720,
  settings: false,
  searchOpen: false,
  query: "",
  findPane: null,
  paletteOpen: false,
  markedUnread: prefs.json<string[]>("facet.unread", []),
  convs: [],
  convsLoaded: false,
  projects: [],
  projectOrder: prefs.json<string[]>("facet.projectOrder", []),
  scope: prefs.get("facet.scope") || null,
  dockWide: prefs.get("facet.dockWide") === "1",
  toast: null,
}));

export function setUnread(id: string, on: boolean) {
  const cur = ui.getState().markedUnread;
  if (cur.includes(id) === on) return;
  const next = on ? [...cur, id] : cur.filter((x) => x !== id);
  prefs.set("facet.unread", JSON.stringify(next));
  ui.setState({ markedUnread: next });
}

let toastSeq = 0;
let toastTimer = 0;
export function toast(text: string) {
  ui.setState({ toast: { text, seq: ++toastSeq } });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ui.setState({ toast: null }), 2800);
}

// `auto`: collapsed because the window is narrow, which is not the user's choice and is not remembered.
export function setCollapsed(collapsed: boolean, auto = false) {
  ui.setState({ collapsed });
  if (!auto) prefs.set("facet.sidebar", collapsed ? "closed" : "open");
}

let listSeq = 0;
export async function loadConvs() {
  const seq = ++listSeq;
  let list: Conv[];
  try {
    list = await invoke<Conv[]>("conv_list", { query: ui.getState().query || null });
  } catch {
    ui.setState({ convsLoaded: true }); // the sidebar must not wait forever for a list that failed
    return;
  }
  if (seq !== listSeq) return; // a newer request is on its way
  ui.setState({ convs: list, convsLoaded: true });
  if (ui.getState().query) return;
  const projects = [...new Set(list.flatMap((c) => (c.project && !c.archived ? [c.project] : [])))];
  if (projects.join("\n") !== ui.getState().projects.join("\n")) ui.setState({ projects });
}

export function startConvs() {
  loadConvs();
  return listen("conversations", () => loadConvs());
}

// ---------- Search (title bar button or Ctrl+K)
export function openSearch() {
  setCollapsed(false);
  ui.setState({ searchOpen: true });
}
export function closeSearch() {
  const { searchOpen, query } = ui.getState();
  if (!searchOpen) return;
  ui.setState({ searchOpen: false, query: "" });
  if (query) loadConvs();
}
