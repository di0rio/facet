// How the sidebar splits the conversation list: pinned on top, archived in their own group.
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
