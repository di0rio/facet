import { Fragment } from "react";

/** Splits a title into words that rise in one after another inside a `.reveal` (see globals.css). */
export function Words({ text, offset = 0 }: { text: string; offset?: number }) {
  return text.split(" ").map((w, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed title; words can repeat
    <Fragment key={`${w}-${i}`}>
      {i > 0 && " "}
      <span className="word" style={{ "--i": i + offset } as React.CSSProperties}>
        {w}
      </span>
    </Fragment>
  ));
}
