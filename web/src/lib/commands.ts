// The palette's rows and how a query narrows them; kept apart from the component so it can be tested.
import type { ReactNode } from "react";

export type Command = {
  id: string;
  label: string;
  icon: ReactNode;
  /** A chat's project: searched too. */
  meta?: string;
  /** Its age, or what it waits for. */
  when?: string;
  /** A chat that waits for the user, said in the agent's colour. */
  needs?: boolean;
  keys?: string;
  run: () => void;
  /** Ctrl+Enter: the same, in a new pane. */
  beside?: () => void;
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** The rows that hold every word of the query, in any order. */
export function filterCommands<T extends Pick<Command, "label" | "meta">>(list: T[], query: string): T[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  return list.filter((c) => {
    const text = norm(`${c.label} ${c.meta ?? ""}`);
    return words.every((w) => text.includes(w));
  });
}
