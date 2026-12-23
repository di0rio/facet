// What git says about the folders on screen, read once per folder and shared by the sidebar, the
// title bar, the message box and the side panel. A folder that cannot be read (no git, not trusted
// yet) has no branch and no changes, never a guess.
import { useEffect } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { invoke } from "../lib/api";
import { t } from "../lib/i18n";

export type Change = { path: string; kind: string };
export type Changes = { list: Change[] | null; error: string | null };
type State = { branch: Record<string, string | null>; changes: Record<string, Changes> };

export const git = createStore<State>(() => ({ branch: {}, changes: {} }));

// Only the newest read of a folder counts: a window focus can start one before another ends.
const last: Record<string, number> = {};
const newest = (key: string) => {
  last[key] = (last[key] ?? 0) + 1;
  const mine = last[key];
  return () => mine === last[key];
};

export function readBranch(dir: string) {
  const current = newest(`branch ${dir}`);
  const put = (b: string | null) => {
    if (current() && git.getState().branch[dir] !== b) git.setState((s) => ({ branch: { ...s.branch, [dir]: b } }));
  };
  return invoke<string | null>("ws_branch", { dir }).then(put, () => put(null));
}

export function readChanges(dir: string) {
  const current = newest(`changes ${dir}`);
  const put = (c: Changes) => current() && git.setState((s) => ({ changes: { ...s.changes, [dir]: c } }));
  return invoke<Change[]>("ws_status", { dir }).then(
    (list) => put({ list, error: null }),
    (e) => put({ list: [], error: /not a git repository/i.test(String(e)) ? t.dock.notGit : String(e) }),
  );
}

/** The branch checked out in each folder, read again when `stamp` changes and on window focus: a
 * checkout can happen outside the app. */
export function useBranches(dirs: string[], stamp?: unknown): Record<string, string | null> {
  const key = dirs.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` only asks for a new read
  useEffect(() => {
    const read = () => {
      for (const d of key.split("\n")) if (d) readBranch(d);
    };
    read();
    addEventListener("focus", read);
    return () => removeEventListener("focus", read);
  }, [key, stamp]);
  return useStore(git, (s) => s.branch);
}

const NONE: Changes = { list: null, error: null };
export const useChanges = (dir: string | null) => useStore(git, (s) => (dir && s.changes[dir]) || NONE);
