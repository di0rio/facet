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
  worktree?: string | null;
  pinned?: boolean;
  archived?: boolean;
};

type State = {
  collapsed: boolean;
  settings: boolean;
  /** The settings section to open on (a card that sends the user to log in opens on Agents). */
  settingsAt?: string;
  /** The bot over the first pane: `id` is null for a new one; `edit` changes it. */
  botPage: { id: string | null; edit?: boolean } | null;
  searchOpen: boolean;
  query: string;
  /** The pane whose find bar (Ctrl+F) is open. */
  findPane: number | null;
  paletteOpen: boolean;
  /** Chats the user marked unread by hand; opening one clears its mark. */
  markedUnread: string[];
  convs: Conv[];
  convsLoaded: boolean;
  toast: { text: string; seq: number } | null;
};

export const ui = createStore<State>(() => ({
  collapsed: prefs.get("facet.sidebar") === "closed" || innerWidth < 720,
  settings: false,
  botPage: null,
  searchOpen: false,
  query: "",
  findPane: null,
  paletteOpen: false,
  markedUnread: prefs.json<string[]>("facet.unread", []),
  convs: [],
  convsLoaded: false,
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
