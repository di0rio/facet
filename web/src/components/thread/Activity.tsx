// A run of tools and reasoning between two messages, folded into one line of plain text that
// says what the agent did ("Ran 6 commands (2 failed)", "Exploring 10 files, 2 searches"), with
// the pictures it saw as thumbnails. Opened, it lists the same rows. A long Code turn was a wall
// of rows to scroll past.
import { memo, useState } from "react";
import { isLive, type Step, summary } from "../../lib/activity";
import { cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { Icon } from "../Icon";
import { Lightbox } from "../Lightbox";
import { Lines, Think, ToolRow } from "./Blocks";

const THUMBS = 3;

// The thread re-renders on every streamed frame and builds the runs afresh; a run whose steps are
// the same objects (setItem keeps the untouched ones) is skipped.
export const Activity = memo(
  function Activity({ steps }: { steps: Step[] }) {
    const [open, setOpen] = useState(false);
    const [view, setView] = useState<{ src: string; title: string } | null>(null);
    const live = steps.some(isLive);
    const failed = steps.some((s) => s.k === "tool" && s.status === "failed");
    const images = steps.flatMap((s) => (s.k === "tool" && s.image ? [{ src: s.image, title: s.title }] : []));
    const lines = steps.reduce<[number, number]>(
      (n, s) => (s.k === "tool" && s.lines ? [n[0] + s.lines[0], n[1] + s.lines[1]] : n),
      [0, 0],
    );
    const [verb, rest] = summary(steps, live);
    return (
      <div className={cx("activity", failed && "failed")}>
        <div className="act-head">
          <button
            className={cx("act-sum", live && "shimmer")}
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <span className="t-verb">{verb}</span>
            {rest && <span className="t-rest">{rest}</span>}
            <Lines n={lines} />
            <Icon id="i-chevron" className="chev" />
          </button>
          {images.slice(0, THUMBS).map((img, i) => (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a run's images only grow at the end
              key={i}
              className="act-thumb"
              type="button"
              aria-label={t.code.imageZoom}
              onClick={() => setView(img)}
            >
              <img alt="" decoding="async" src={img.src} />
            </button>
          ))}
          {images.length > THUMBS && <span className="act-more">+{images.length - THUMBS}</span>}
        </div>
        {open && (
          <div className="act-body">
            {steps.map((s) => (s.k === "tool" ? <ToolRow key={s.key} it={s} /> : <Think key={s.key} it={s} />))}
          </div>
        )}
        {view && <Lightbox src={view.src} name={view.title} onClose={() => setView(null)} />}
      </div>
    );
  },
  (a, b) => a.steps.length === b.steps.length && a.steps.every((s, i) => s === b.steps[i]),
);
