// A run of tools and reasoning between two messages, folded into one line that says what the
// agent did ("Ran 3 commands, read 2 files, 1 failed"), with the pictures it saw as thumbnails.
// Opened, it shows the same rows as before. A long Code turn was a wall of pills to scroll past.
import { useState } from "react";
import { cx, fmtSecs } from "../../lib/format";
import { t } from "../../lib/i18n";
import type { Item } from "../../state/chats";
import { Icon } from "../Icon";
import { Lightbox } from "../Lightbox";
import { Think, ToolRow, toolIcon } from "./Blocks";

export type Step = Item & { k: "tool" | "think" };

const KIND: Record<string, "cmd" | "read" | "edit" | "search" | "fetch"> = {
  execute: "cmd",
  read: "read",
  edit: "edit",
  write: "edit",
  delete: "edit",
  move: "edit",
  search: "search",
  fetch: "fetch",
};
const live = (s: Step) => (s.k === "think" ? !s.done : s.status === "running" || s.status === "pending");

export function summary(steps: Step[]) {
  const n: Record<string, number> = {};
  let secs = 0;
  let failed = 0;
  for (const s of steps) {
    if (s.k === "think") {
      secs += s.secs ?? 0;
      continue;
    }
    const k = KIND[s.tool] ?? "other";
    n[k] = (n[k] ?? 0) + 1;
    if (s.status === "failed") failed++;
  }
  const a = t.activity;
  const parts: string[] = [];
  const add = (k: string, one: string, many: (v: { n: number }) => string) => {
    if (n[k]) parts.push(n[k] === 1 ? one : many({ n: n[k] }));
  };
  add("cmd", a.cmd, a.cmds);
  add("read", a.read, a.reads);
  add("edit", a.edit, a.edits);
  add("search", a.search, a.searches);
  add("fetch", a.fetch, a.fetches);
  add("other", a.other, a.others);
  if (!parts.length && secs) parts.push(a.thought({ time: fmtSecs(secs) }));
  if (failed) parts.push((failed === 1 ? a.failed : a.faileds)({ n: failed }));
  const text = parts.join(", ") || a.thinking;
  return text[0].toUpperCase() + text.slice(1);
}

const THUMBS = 3;

export function Activity({ steps }: { steps: Step[] }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const running = steps.findLast(live);
  const failed = steps.some((s) => s.k === "tool" && s.status === "failed");
  const images = steps.flatMap((s) => (s.k === "tool" && s.image ? [s.image] : []));
  // While it runs, the line names what is happening now, like the single pill did.
  const now = running && (running.k === "think" ? t.activity.thinking : running.title);
  return (
    <div className={cx("activity", running && "live", failed && "failed")}>
      <div className="act-head">
        <button className="act-sum" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon id={running?.k === "tool" ? toolIcon(running.tool) : "i-tool"} className="ico" />
          <span className="act-text">{summary(steps)}</span>
          {now && <span className="act-now">{now}</span>}
          <Icon id="i-chevron" className="chev" />
        </button>
        {images.slice(0, THUMBS).map((src, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: a run's images only grow at the end
            key={i}
            className="act-thumb"
            type="button"
            aria-label={t.code.imageZoom}
            onClick={() => setView(src)}
          >
            <img alt="" decoding="async" src={src} />
          </button>
        ))}
        {images.length > THUMBS && <span className="act-more">+{images.length - THUMBS}</span>}
      </div>
      {open && (
        <div className="act-body">
          {steps.map((s) => (s.k === "tool" ? <ToolRow key={s.key} it={s} /> : <Think key={s.key} it={s} />))}
        </div>
      )}
      {view && <Lightbox src={view} name="" onClose={() => setView(null)} />}
    </div>
  );
}
