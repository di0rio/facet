import { useStore } from "zustand";
import { catalog } from "./catalog";
import { chats, type Entry } from "./chats";
import { layout, type Pane } from "./panes";
import { ui } from "./ui";

type Ui = ReturnType<typeof ui.getState>;
type Cat = ReturnType<typeof catalog.getState>;
type Lay = ReturnType<typeof layout.getState>;

export const useUi = <T>(sel: (s: Ui) => T) => useStore(ui, sel);
export const useCatalog = <T>(sel: (s: Cat) => T) => useStore(catalog, sel);
export const useLayout = <T>(sel: (s: Lay) => T) => useStore(layout, sel);
export const usePane = <T>(key: number, sel: (p: Pane) => T) => useStore(layout, (s) => sel(s.panes[key]));
export const useEntry = <T>(conv: number, sel: (e: Entry | undefined) => T) =>
  useStore(chats, (s) => sel(s.entries[conv]));
