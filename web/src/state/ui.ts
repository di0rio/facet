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
  searchOpen: boolean;
  query: string;
  /** The pane whose find bar (Ctrl+F) is open. */
  findPane: number | null;
  convs: Conv[];
  convsLoaded: boolean;
  toast: { text: string; seq: number } | null;
};

export const ui = createStore<State>(() => ({
  collapsed: prefs.get("facet.sidebar") === "closed" || innerWidth < 720,
  settings: false,
  searchOpen: false,
  query: "",
  findPane: null,
  convs: [],
  convsLoaded: false,
  toast: null,
}));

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
