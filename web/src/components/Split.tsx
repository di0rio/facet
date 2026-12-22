// Split view: several conversations side by side, up to four. The layout is a binary tree of
// splits; panes are positioned absolutely from it in fractions of the area, so a window resize
// needs no work. Reopening the app puts the panes, their sizes and their chats back.
import { type CSSProperties, type PointerEvent as RPointerEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import { cx } from "../lib/format";
import { t } from "../lib/i18n";
import { prefs } from "../lib/storage";
import { focusPane, openConv } from "../state/actions";
import { dropEntry, getEntry } from "../state/chats";
import { useLayout } from "../state/hooks";
import {
  type Box,
  freshPane,
  getPane,
  layout,
  leaves,
  MAX_PANES,
  paneOf,
  parentOf,
  shownElsewhere,
  type Tree,
} from "../state/panes";
import { signal } from "../state/signals";
import { toast } from "../state/ui";
import { Pane } from "./Pane";

const clampRatio = (r: number) => Math.min(0.85, Math.max(0.15, r));

type Div = { path: string; dir: "row" | "col"; ratio: number; box: Box; at: number };
// Fractions of the split area for every leaf and divider. A divider is known by its path from the
// root ("", "a", "ab"...), which survives the tree being copied on every change.
function place(n: Tree, box: Box, path: string, out: { panes: Map<number, Box>; divs: Div[] }) {
  if ("leaf" in n) {
    out.panes.set(n.leaf, box);
    return;
  }
  const { x, y, w, h } = box;
  if (n.dir === "row") {
    const wa = w * n.ratio;
    out.divs.push({ path, dir: n.dir, ratio: n.ratio, box, at: x + wa });
    place(n.a, { x, y, w: wa, h }, `${path}a`, out);
    place(n.b, { x: x + wa, y, w: w - wa, h }, `${path}b`, out);
  } else {
    const ha = h * n.ratio;
    out.divs.push({ path, dir: n.dir, ratio: n.ratio, box, at: y + ha });
    place(n.a, { x, y, w, h: ha }, `${path}a`, out);
    place(n.b, { x, y: y + ha, w, h: h - ha }, `${path}b`, out);
  }
}

/** Where each pane sits, as last drawn: the drop zones read it. */
let lastBoxes = new Map<number, Box>();

function setRatio(path: string, ratio: number) {
  const tree = structuredClone(layout.getState().tree);
  let n: Tree = tree;
  for (const c of path) if (!("leaf" in n)) n = c === "a" ? n.a : n.b;
  if ("leaf" in n) return;
  n.ratio = clampRatio(ratio);
  layout.setState({ tree });
}

const pct = (v: number) => `${v * 100}%`;
const boxStyle = (b: Box): CSSProperties => ({ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) });

// ---------- Layout changes
/** Splits pane `key`: the new pane goes "before" (left/top) or "after" it. `id` opens a chat in it. */
export function splitPane(key: number, dir: "row" | "col", side: "before" | "after", id?: string) {
  const s = layout.getState();
  if (leaves().length >= MAX_PANES) {
    toast(t.split.full);
    return null;
  }
  const at = parentOf(key);
  if (!at) return null;
  const k = s.nextKey;
  const fresh: Tree = { leaf: k };
  const old: Tree = { leaf: key };
  const tree = structuredClone(s.tree);
  const node = findLeaf(tree, key);
  if (!node) return null;
  const replacement: Tree = { dir, ratio: 0.5, a: side === "before" ? fresh : old, b: side === "before" ? old : fresh };
  Object.assign(node, replacement);
  delete (node as { leaf?: number }).leaf;
  layout.setState({ tree, nextKey: k + 1, panes: { ...s.panes, [k]: freshPane(k) }, focused: k });
  if (id) openConv(k, id);
  // A frame later: the new pane's message box is not on screen yet, and until it has the focus,
  // typing would still go to the old pane.
  else if (!restoring) requestAnimationFrame(() => signal(k, "focusDraft"));
  saveLayout();
  return k;
}

export function closePane(key: number) {
  if (key === 0) return;
  const s = layout.getState();
  const tree = structuredClone(s.tree);
  const at = parentOfIn(tree, key);
  if (!at?.up) return;
  const up = at.up as Extract<Tree, { dir: string }>;
  const sibling = up.a === at.node ? up.b : up.a;
  for (const p of ["dir", "ratio", "a", "b"]) delete (up as Record<string, unknown>)[p];
  Object.assign(up, sibling);
  // Its conversation keeps running in Rust if it was answering; only the view goes.
  const p = getPane(key);
  if (p) {
    const e = getEntry(p.conv);
    if (e && !e.busy && !e.queue.length && !shownElsewhere(p.conv, key)) dropEntry(p.conv);
    signal(-1, "termDrop", p.openId ?? `draft-${key}`);
  }
  const { [key]: _, ...panes } = s.panes;
  const focused = s.focused === key || !panes[s.focused] ? leaves(tree)[0] : s.focused;
  layout.setState({ tree, panes, focused });
  focusPane(focused);
  saveLayout();
}

// Ctrl+T (not Ctrl+Alt+T: most Linux desktops open a terminal with it): one more pane per press.
// The biggest pane splits along its longer side, so 2 sit side by side and 4 end up as a grid.
export function autoSplit(id?: string) {
  const keys = leaves();
  if (keys.length >= MAX_PANES) return toast(t.split.full);
  let best = keys[0];
  let area = -1;
  let rect: DOMRect | null = null;
  for (const k of keys) {
    const r = document.querySelector(`.pane[data-key="${k}"]`)?.getBoundingClientRect();
    if (r && r.width * r.height > area) {
      area = r.width * r.height;
      best = k;
      rect = r;
    }
  }
  splitPane(best, !rect || rect.width >= rect.height ? "row" : "col", "after", id);
}

/** Opens `id` in pane `key`, or brings forward the pane that already shows it. */
export function openIn(key: number, id: string) {
  const shown = paneOf(id);
  if (shown !== null) return focusPane(shown);
  openConv(key, id);
}

function findLeaf(n: Tree, key: number): Tree | null {
  if ("leaf" in n) return n.leaf === key ? n : null;
  return findLeaf(n.a, key) ?? findLeaf(n.b, key);
}
function parentOfIn(n: Tree, key: number, up: Tree | null = null): { node: Tree; up: Tree | null } | null {
  if ("leaf" in n) return n.leaf === key ? { node: n, up } : null;
  return parentOfIn(n.a, key, n) ?? parentOfIn(n.b, key, n);
}

// ---------- Saved layout: { c: chat id } leaves, { dir, ratio, a, b } splits.
type Saved = { c: string | null } | { dir: "row" | "col"; ratio: number; a: Saved; b: Saved };
let restoring = false;
const ser = (n: Tree): Saved =>
  "leaf" in n ? { c: getPane(n.leaf)?.openId ?? null } : { dir: n.dir, ratio: n.ratio, a: ser(n.a), b: ser(n.b) };
let lastSaved = "";
export function saveLayout() {
  if (restoring) return;
  const json = JSON.stringify(ser(layout.getState().tree));
  if (json === lastSaved) return;
  lastSaved = json;
  prefs.set("facet.layout", json);
}
// Not only on tree changes: opening a chat only sets the pane's `openId`, and it lands after an
// await, so a save tied to the tree alone kept `{ c: null }` and the app reopened empty.
layout.subscribe(saveLayout);
export function restoreLayout() {
  const saved = prefs.json<Saved | null>("facet.layout", null);
  if (!saved) return;
  restoring = true;
  const build = (n: Saved, key: number) => {
    if ("c" in n) {
      if (n.c) openConv(key, n.c).catch(() => {});
      return;
    }
    const k = splitPane(key, n.dir, "after");
    if (k === null) return;
    const at = parentOf(key)?.up;
    if (at && !("leaf" in at)) {
      at.ratio = clampRatio(Number(n.ratio) || 0.5);
      layout.setState({ tree: structuredClone(layout.getState().tree) });
    }
    build(n.a, key);
    build(n.b, k);
  };
  try {
    build(saved, 0);
  } catch {
    /* a layout from an older version: start clean */
  }
  layout.setState({ focused: 0 });
  restoring = false;
}

// ---------- The component
export function Split() {
  const tree = useLayout((s) => s.tree);
  const focused = useLayout((s) => s.focused);
  // A shallow compare: a fresh array on every read would make React redraw forever.
  // Only the tree's panes: a team keeps its members' panes off the split (state/team.ts).
  const keys = useLayout(useShallow((s) => leaves(s.tree)));
  const area = useRef<HTMLDivElement>(null);
  const [dragDir, setDragDir] = useState<"row" | "col" | null>(null);
  const [drop, setDrop] = useState<DropState | null>(null);
  const on = !("leaf" in tree);
  const out = { panes: new Map<number, Box>(), divs: [] as Div[] };
  if (on) place(tree, { x: 0, y: 0, w: 1, h: 1 }, "", out);
  lastBoxes = out.panes;
  const ring = on ? out.panes.get(focused) : null;

  useEffect(() => {
    const onDrag = (e: Event) => setDrop((e as CustomEvent<DropState | null>).detail);
    addEventListener("facet:split-drop", onDrag);
    return () => removeEventListener("facet:split-drop", onDrag);
  }, []);

  const grab = (d0: Div) => (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const d = e.currentTarget;
    d.setPointerCapture(e.pointerId);
    setDragDir(d0.dir);
    const r = area.current?.getBoundingClientRect();
    if (!r) return;
    const b = d0.box; // a divider's own box only depends on its ancestors, which do not move
    const move = (ev: PointerEvent) => {
      const f =
        d0.dir === "row"
          ? ((ev.clientX - r.left) / r.width - b.x) / b.w
          : ((ev.clientY - r.top) / r.height - b.y) / b.h;
      setRatio(d0.path, f);
    };
    const up = () => {
      setDragDir(null);
      d.removeEventListener("pointermove", move);
      d.removeEventListener("pointerup", up);
      d.removeEventListener("pointercancel", up);
      saveLayout();
    };
    d.addEventListener("pointermove", move);
    d.addEventListener("pointerup", up);
    d.addEventListener("pointercancel", up);
  };

  return (
    <div
      className={cx("split", on && "on", dragDir && "dragging", drop && "dropping")}
      id="split"
      ref={area}
      data-dir={dragDir ?? undefined}
    >
      {/* A copy: sorted in place, the list the store compares with changed under it, and with three
          panes React redrew forever. */}
      {[...keys]
        .sort((a, b) => a - b)
        .map((k) => (
          <Pane key={k} paneKey={k} style={on ? boxStyle(out.panes.get(k) as Box) : undefined} />
        ))}
      {out.divs.map((dv) => {
        const style: CSSProperties =
          dv.dir === "row"
            ? { left: pct(dv.at), top: pct(dv.box.y), height: pct(dv.box.h) }
            : { top: pct(dv.at), left: pct(dv.box.x), width: pct(dv.box.w) };
        return (
          // biome-ignore lint/a11y/useSemanticElements: a draggable separator between panes
          <div
            key={dv.path}
            className="split-div"
            data-dir={dv.dir}
            role="separator"
            aria-label={t.split.resize}
            aria-orientation={dv.dir === "row" ? "vertical" : "horizontal"}
            aria-valuenow={Math.round(dv.ratio * 100)}
            tabIndex={0}
            style={style}
            onPointerDown={grab(dv)}
            onKeyDown={(e) => {
              const step = ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>)[
                e.key
              ];
              if (!step) return;
              e.preventDefault();
              setRatio(dv.path, dv.ratio + step * 0.05);
              saveLayout();
            }}
          />
        );
      })}
      {/* The focused pane: where the sidebar opens chats and the shortcuts act. */}
      <div className="pane-ring" hidden={!ring} style={ring ? boxStyle(ring) : undefined} />
      {drop && (
        <div className="split-drop">
          <div className="split-zone" hidden={!drop.hit} style={drop.hit ? boxStyle(drop.hit.z) : undefined}>
            <span className="split-zone-label">{drop.hit?.side === "center" ? t.split.openHere : t.split.split}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Drag a conversation from the sidebar onto a pane: the edges split, the middle opens
// it there.
export type Hit = { key: number; side: "left" | "right" | "top" | "bottom" | "center"; z: Box };
type DropState = { hit: Hit | null };

export function dropTarget(x: number, y: number): Hit | null {
  const el = document.getElementById("split");
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const fx = (x - r.left) / r.width;
  const fy = (y - r.top) / r.height;
  if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
  const tree = layout.getState().tree;
  const boxes =
    "leaf" in tree
      ? [{ key: tree.leaf, box: { x: 0, y: 0, w: 1, h: 1 } }]
      : leaves().map((key) => ({ key, box: lastBoxes.get(key) as Box }));
  const hit = boxes.find(({ box: b }) => b && fx >= b.x && fx <= b.x + b.w && fy >= b.y && fy <= b.y + b.h);
  if (!hit) return null;
  const b = hit.box;
  const lx = (fx - b.x) / b.w;
  const ly = (fy - b.y) / b.h;
  const edges = { left: lx, right: 1 - lx, top: ly, bottom: 1 - ly };
  const [edge, dist] = Object.entries(edges).sort((p, q) => p[1] - q[1])[0];
  const side = (dist < 0.28 && leaves().length < MAX_PANES ? edge : "center") as Hit["side"];
  const z = { ...b };
  if (side === "left") z.w = b.w / 2;
  if (side === "right") {
    z.w = b.w / 2;
    z.x = b.x + b.w / 2;
  }
  if (side === "top") z.h = b.h / 2;
  if (side === "bottom") {
    z.h = b.h / 2;
    z.y = b.y + b.h / 2;
  }
  return { key: hit.key, side, z };
}

export function dropConv(id: string, hit: Hit) {
  if (hit.side === "center") return openIn(hit.key, id);
  const shown = paneOf(id);
  if (shown !== null) return focusPane(shown);
  const dir = hit.side === "left" || hit.side === "right" ? "row" : "col";
  splitPane(hit.key, dir, hit.side === "left" || hit.side === "top" ? "before" : "after", id);
}

export const showDrop = (state: DropState | null) =>
  dispatchEvent(new CustomEvent("facet:split-drop", { detail: state }));

/** The dragged row's title follows the pointer. */
export function Ghost({ text, x, y }: { text: string; x: number; y: number }) {
  const el = useRef<HTMLDivElement>(null);
  // Kept inside the window: near the right edge it would be cut off.
  const gx = Math.min(x + 12, innerWidth - (el.current?.offsetWidth ?? 0) - 8);
  return createPortal(
    <div className="split-ghost glass" ref={el} style={{ transform: `translate(${gx}px, ${y + 10}px)` }}>
      {text}
    </div>,
    document.body,
  );
}
