// The project's file list, shared by the side panel and the "@" picker: one read per folder.
import { invoke } from "./api";

let cache: { dir: string; list: Promise<string[]> } | null = null;
export function workspaceFiles(dir: string | null): Promise<string[]> {
  if (!dir) return Promise.resolve([]);
  if (cache?.dir !== dir) cache = { dir, list: invoke<string[]>("ws_files", { dir }).catch(() => []) };
  return cache.list;
}
/** The agent may have created or removed files. */
export const forgetFiles = () => {
  cache = null;
};

// Fuzzy match: the query's letters in order, rewarding runs and word starts and the file name.
export function fuzzy(query: string, path: string) {
  const q = query.toLowerCase();
  const s = path.toLowerCase();
  let qi = 0;
  let score = 0;
  let last = -2;
  for (let i = 0; i < s.length && qi < q.length; i++) {
    if (s[i] !== q[qi]) continue;
    score += 1 + (last === i - 1 ? 3 : 0) + (i === 0 || "/._-".includes(s[i - 1]) ? 4 : 0);
    last = i;
    qi++;
  }
  if (qi < q.length) return -1;
  return score + (s.slice(s.lastIndexOf("/") + 1).includes(q) ? 10 : 0) - s.length * 0.05;
}

export const rankFiles = (q: string, list: string[], max: number) =>
  list
    .map((p) => [fuzzy(q, p), p] as const)
    .filter((h) => h[0] >= 0)
    .sort((a, b) => b[0] - a[0])
    .slice(0, max)
    .map((h) => h[1]);
