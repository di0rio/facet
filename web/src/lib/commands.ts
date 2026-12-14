// The palette's list and how a query narrows it; kept apart from the component so it can be tested.
export type Command = { id: string; label: string; keys?: string; run: () => void };

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Commands whose label holds every word of the query, in any order. */
export function filterCommands(list: Command[], query: string) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  return list.filter((c) => words.every((w) => norm(c.label).includes(w)));
}
