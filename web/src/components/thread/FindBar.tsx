// Ctrl+F inside a conversation. Matches are painted with the CSS Custom Highlight API, so the
// thread's DOM (owned by React and by the markdown blocks) is never touched.
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { focusIfLost } from "../../lib/focus";
import { composing, reduceMotion } from "../../lib/format";
import { t } from "../../lib/i18n";
import { useUi } from "../../state/hooks";
import { ui } from "../../state/ui";

const ALL = "find";
const CURRENT = "find-current";

function clearHighlights() {
  CSS.highlights?.delete(ALL);
  CSS.highlights?.delete(CURRENT);
}

function findRanges(root: Element, query: string): Range[] {
  const needle = query.toLowerCase();
  const out: Range[] = [];
  // One visibility check per element, not per text node: each one forces a layout.
  const seen = new Map<Element, boolean>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent) continue;
    let visible = seen.get(parent);
    if (visible === undefined) {
      // Collapsed thinking and closed tool details hold text nobody can see or scroll to.
      visible = parent.checkVisibility();
      seen.set(parent, visible);
    }
    if (!visible) continue;
    const text = node.nodeValue ?? "";
    const hay = text.toLowerCase();
    // A few letters change length when lowered ("İ"); their offsets would not map back.
    if (hay.length !== text.length) continue;
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) {
      const r = new Range();
      r.setStart(node, i);
      r.setEnd(node, i + needle.length);
      out.push(r);
    }
  }
  return out;
}

const sameRanges = (a: Range[], b: Range[]) =>
  a.length === b.length &&
  a.every((r, i) => r.startContainer === b[i].startContainer && r.startOffset === b[i].startOffset);

// Centres the match itself: a long paragraph or code block centred whole could leave it off screen.
function show(root: Element, r: Range) {
  const box = r.getBoundingClientRect();
  const view = root.getBoundingClientRect();
  root.scrollBy({
    top: box.top + box.height / 2 - (view.top + view.height / 2),
    behavior: reduceMotion() ? "auto" : "smooth",
  });
}

const threadOf = (paneKey: number) => document.querySelector(`.pane[data-key="${paneKey}"] .thread`);

export function closeFind() {
  ui.setState({ findPane: null });
}

export function FindBar({ paneKey }: { paneKey: number }) {
  const open = useUi((s) => s.findPane === paneKey);
  const [query, setQuery] = useState("");
  const [ranges, setRanges] = useState<Range[]>([]);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  // A new query shows its first match once, as a browser does.
  const reveal = useRef(false);
  // The current match by place, not by number: text streamed in above it shifts the numbers.
  const anchor = useRef<{ node: Node; offset: number } | null>(null);

  // Ctrl+F again while open selects the text, like a browser.
  useEffect(() => {
    if (!open) return;
    const from = document.activeElement;
    input.current?.focus();
    input.current?.select();
    const reselect = () => {
      input.current?.focus();
      input.current?.select();
    };
    addEventListener("facet-find", reselect);
    return () => {
      removeEventListener("facet-find", reselect);
      focusIfLost(() => from);
    };
  }, [open]);

  // Searched again whenever the thread changes, so a streaming reply gains its matches.
  useEffect(() => {
    if (!open || !query) {
      setRanges([]);
      return;
    }
    const root = threadOf(paneKey);
    if (!root) return;
    let timer = 0;
    const run = () => {
      timer = 0;
      const next = findRanges(root, query);
      setRanges((prev) => (sameRanges(prev, next) ? prev : next));
      // Only right after typing: a match arriving later in the stream must not move the view.
      if (reveal.current) {
        reveal.current = false;
        if (next.length) show(root, next[0]);
      }
    };
    run();
    // A whole-thread walk per streamed frame would stutter a long chat; a pause is enough.
    const watch = new MutationObserver(() => {
      if (!timer) timer = window.setTimeout(run, 150);
    });
    watch.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      clearTimeout(timer);
    };
  }, [open, query, paneKey]);

  useEffect(() => {
    const a = anchor.current;
    const kept = a ? ranges.findIndex((r) => r.startContainer === a.node && r.startOffset === a.offset) : -1;
    setAt((i) => (kept !== -1 ? kept : Math.min(i, Math.max(ranges.length - 1, 0))));
  }, [ranges]);

  useEffect(() => {
    if (!open || !ranges.length) return clearHighlights();
    CSS.highlights.set(ALL, new Highlight(...ranges));
    const cur = ranges[Math.min(at, ranges.length - 1)];
    anchor.current = { node: cur.startContainer, offset: cur.startOffset };
    CSS.highlights.set(CURRENT, new Highlight(cur));
    return clearHighlights;
  }, [open, ranges, at]);

  const jump = (to: number) => {
    if (!ranges.length) return;
    const i = (to + ranges.length) % ranges.length;
    setAt(i);
    const root = threadOf(paneKey);
    if (root) show(root, ranges[i]);
  };

  if (!open) return null;
  const count = query ? (ranges.length ? t.app.findCount({ n: at + 1, total: ranges.length }) : t.app.findNone) : "";
  return (
    <search
      className="find-bar"
      aria-label={t.app.findLabel}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Stops here so the pane's own Esc (stop the reply) does not fire too.
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        closeFind();
      }}
    >
      <input
        ref={input}
        type="search"
        value={query}
        placeholder={t.app.findLabel}
        aria-label={t.app.findLabel}
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
          anchor.current = null;
          reveal.current = true;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !composing(e)) {
            e.preventDefault();
            jump(e.shiftKey ? at - 1 : at + 1);
          }
        }}
      />
      <span className="find-count" aria-live="polite">
        {count}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label={t.app.findPrev}
        data-tip={t.app.findPrev}
        disabled={!ranges.length}
        onClick={() => jump(at - 1)}
      >
        <ChevronUp aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={t.app.findNext}
        data-tip={t.app.findNext}
        disabled={!ranges.length}
        onClick={() => jump(at + 1)}
      >
        <ChevronDown aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={t.app.findClose}
        data-tip={t.app.findClose}
        onClick={closeFind}
      >
        <X aria-hidden="true" />
      </button>
    </search>
  );
}
