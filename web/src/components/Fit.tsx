import type { ReactNode } from "react";

/** Text in a box as wide as the widest of `all`, so changing it never moves what sits beside it. */
export function Fit({ id, text, all }: { id?: string; text: ReactNode; all: string[] }) {
  return (
    <span className="fit" id={id}>
      <span>{text}</span>
      {[...new Set(all)].map((s) => (
        <span key={s} className="fit-ghost" aria-hidden="true">
          {s}
        </span>
      ))}
    </span>
  );
}
