// How the sidebar splits the conversation list (pinned on top, archived in their own group), and
// which chats the home offers to pick up again.
import type { Conv } from "../state/ui";

export function splitConvs(convs: Conv[], query: string) {
  // A search shows archived chats where they would be; otherwise they wait in their own group.
  const archived = query ? [] : convs.filter((c) => c.archived);
  const live = query ? convs : convs.filter((c) => !c.archived);
  return { pinned: live.filter((c) => c.pinned), rest: live.filter((c) => !c.pinned), archived };
}

/** Project folders in the order the user dragged them into. A folder never placed by hand comes
 * first, by recency, so a new project shows up where it is easy to find. */
export function orderProjects(byRecency: string[], saved: string[]) {
  const rank = new Map(saved.map((d, i) => [d, i]));
  const fresh = byRecency.filter((d) => !rank.has(d));
  const placed = byRecency.filter((d) => rank.has(d)).sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
  return [...fresh, ...placed];
}

/** `order` with `dir` moved next to `target`. */
export function moveProject(order: string[], dir: string, target: string, after: boolean) {
  if (dir === target) return order;
  const rest = order.filter((d) => d !== dir);
  const at = rest.indexOf(target);
  if (at === -1) return order;
  rest.splice(after ? at + 1 : at, 0, dir);
  return rest;
}

/** One project's chats by the folder they work in: the project itself first, then its worktrees by
 * recency. A chat whose worktree is gone works in the project. */
export function byFolder(convs: Conv[], project: string) {
  const dirs = new Map<string, Conv[]>([[project, []]]);
  for (const c of convs) {
    const dir = c.worktree || project;
    dirs.set(dir, [...(dirs.get(dir) ?? []), c]);
  }
  return [...dirs].filter(([, list]) => list.length).map(([dir, list]) => ({ dir, list }));
}

/** What stands for a project with no icon: "oss-board" is OB, "facet" is Fa. */
export function initials(name: string) {
  const [a = "", b] = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return b ? (a[0] + b[0]).toUpperCase() : a.slice(0, 1).toUpperCase() + a.slice(1, 2).toLowerCase();
}

export const RANK = ["needs", "unread", "running"];
/** What to pick up from an empty chat: the ones waiting for the user first, then the latest. */
export function resumable(convs: Conv[], states: Map<string, string>, project: string | null, max: number) {
  const rank = (c: Conv) => {
    const i = RANK.indexOf(states.get(c.id) ?? "");
    return i === -1 ? RANK.length : i;
  };
  return convs
    .filter((c) => !c.archived && (!project || c.project === project))
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt)
    .slice(0, max);
}
