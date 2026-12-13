"use client";

import { motion, useInView, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent } from "@/lib/agents";
import { CodeDemo, ContextDemo, ModelDemo } from "./Demos";
import { Lead, Section, SplitHead, TurnHead, Wrap } from "./Section";

/**
 * The features set straight on the page, no frames: two ruled rows of two columns, each a live
 * figure over its title and text. The rules between them are the only structure.
 */
export function Features() {
  const f = t.components.features;
  return (
    // Clipped sideways: the effort demo's Ultracode ring grows past the column at the track's end.
    <Section className="overflow-x-clip">
      <Wrap>
        <TurnHead step="features" />
        <SplitHead title={f.title}>
          <Lead>{f.lead}</Lead>
        </SplitHead>
      </Wrap>
      <Wrap className="mt-14 sm:mt-20">
        <div className="grid border-t border-line lg:grid-cols-[1.3fr_1fr]">
          <Col title={f.splitTitle} body={f.splitBody} figure="h-[30rem] sm:h-[28rem]">
            <KeysSplit />
          </Col>
          <Col title={f.codeTitle} body={f.codeBody} figure="h-[28rem]">
            <CodeDemo />
          </Col>
        </div>
        <div className="grid border-y border-line lg:grid-cols-[1fr_1.3fr]">
          <Col title={f.chatTitle} body={f.chatBody} figure="h-[22rem]">
            <ContextDemo />
          </Col>
          <Col title={f.modelsTitle} body={f.modelsBody} figure="h-[34rem] sm:h-[22rem]">
            <ModelDemo />
          </Col>
        </div>
      </Wrap>
    </Section>
  );
}

/** One column of a ruled row: the figure on the page, then its title and text. */
function Col({ title, body, figure, children }: { title: string; body: string; figure: string; children: ReactNode }) {
  return (
    <article className="flex min-w-0 flex-col border-line lg:px-10 lg:first:pl-0 lg:last:pr-0 [&+&]:border-t lg:[&+&]:border-t-0 lg:[&+&]:border-l">
      <div className={`relative mt-10 ${figure}`}>{children}</div>
      <div className="pt-8 pb-10">
        <h3 className="text-lg font-medium tracking-[-0.01em] text-fg">{title}</h3>
        <p className="mt-2 max-w-[46ch] text-pretty text-[15px] leading-relaxed text-fg-3">{body}</p>
      </div>
    </article>
  );
}

const ROWS = [
  ["`", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "\\"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M"],
];
// What plays while nobody types: open panes up to four, switch one, close back down to one.
const SCRIPT = ["T", "\\", "T", "4", "W", "W", "W", "2", "T", "6", "W"];
// Pane grid areas by count: one chat, a vertical split, the right half split again, then 2×2.
const AREAS = [
  ["1 / 1 / 3 / 3"],
  ["1 / 1 / 3 / 2", "1 / 2 / 3 / 3"],
  ["1 / 1 / 3 / 2", "1 / 2 / 2 / 3", "2 / 2 / 3 / 3"],
  ["1 / 1 / 2 / 2", "1 / 2 / 2 / 3", "2 / 1 / 3 / 2", "2 / 2 / 3 / 3"],
];

type Pane = { id: number; agent: Agent };
type Panes = { panes: Pane[]; focus: number; next: number };

/** What Ctrl+key does to the panes in the app (web/src/App.tsx): T and \ add one, W closes, 1–6 switch. */
function apply(s: Panes, key: string): Panes {
  if (key === "T" || key === "\\") {
    if (s.panes.length >= 4) return s;
    const used = new Set(s.panes.map((p) => p.agent));
    const agent = AGENTS.find((a) => !used.has(a)) ?? "claude";
    return { panes: [...s.panes, { id: s.next, agent }], focus: s.next, next: s.next + 1 };
  }
  if (key === "W") {
    if (s.panes.length <= 1) return s;
    const rest = s.panes.filter((p) => p.id !== s.focus);
    return { ...s, panes: rest, focus: rest[rest.length - 1].id };
  }
  const agent = AGENTS[Number(key) - 1];
  return { ...s, panes: s.panes.map((p) => (p.id === s.focus ? { ...p, agent } : p)) };
}
const KEYS = new Set(["T", "\\", "W", "1", "2", "3", "4", "5", "6"]);

/**
 * The app's panes over a keyboard that drives them. Pressing T, \, W or 1–6 (with or without Ctrl:
 * the browser keeps Ctrl+T and Ctrl+W for itself) does what Ctrl+that key does in the app. While
 * nobody types, the shortcuts play by themselves, only while the figure is on screen.
 */
function KeysSplit() {
  const f = t.components.features;
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { amount: 0.4 });
  const reduced = useReducedMotion();
  const [s, setS] = useState<Panes>({ panes: [{ id: 0, agent: "claude" }], focus: 0, next: 1 });
  const [lit, setLit] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);

  const press = useCallback((key: string) => {
    setLit(key);
    setS((cur) => apply(cur, key));
  }, []);

  // The visitor's own keys, outside text fields.
  useEffect(() => {
    if (!seen) return;
    const down = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.repeat) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]")) return;
      const key = e.code === "Backslash" || e.code === "IntlBackslash" ? "\\" : e.key.toUpperCase();
      if (!KEYS.has(key)) return;
      setTyped(true);
      press(key);
    };
    const up = () => setLit(null);
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
    };
  }, [seen, press]);

  // The script, until the visitor types.
  useEffect(() => {
    if (typed || !seen || reduced) return;
    let i = 0;
    let off: ReturnType<typeof setTimeout> | undefined;
    const id = setInterval(() => {
      press(SCRIPT[i % SCRIPT.length]);
      i++;
      off = setTimeout(() => setLit(null), 380);
    }, 1300);
    return () => {
      clearInterval(id);
      clearTimeout(off);
    };
  }, [typed, seen, reduced, press]);

  const pills = [
    { keys: "T", label: f.keyAdd, on: lit === "T" },
    { keys: "\\", label: f.keySplit, on: lit === "\\" },
    { keys: "W", label: f.keyClose, on: lit === "W" },
    { keys: "1–6", label: f.keyAgent, on: !!lit && /^[1-6]$/.test(lit) },
  ];

  return (
    <div ref={ref} className="absolute inset-0 flex flex-col gap-6">
      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-2">
        {s.panes.map((p, i) => (
          <motion.button
            type="button"
            key={p.id}
            layout
            data-agent={p.agent}
            aria-pressed={s.focus === p.id}
            aria-label={AGENT_NAMES[p.agent]}
            onClick={() => setS((cur) => ({ ...cur, focus: p.id }))}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            style={{ gridArea: AREAS[s.panes.length - 1][i] }}
            className="relative flex min-h-0 cursor-pointer flex-col overflow-hidden rounded-xl border border-line bg-bg text-left transition-[border-color,box-shadow,background-color] duration-300 aria-pressed:border-[color-mix(in_srgb,var(--primary)_55%,transparent)] aria-pressed:shadow-[0_0_30px_-10px_var(--primary)]"
          >
            <span className="flex h-7 shrink-0 items-center gap-2 border-b border-line px-3 text-[11px] text-fg-3">
              <span className="size-1.5 rounded-full bg-primary" />
              {AGENT_NAMES[p.agent]}
            </span>
            {/* A chat's shape, not its words: a question, a reply, a tool pill. */}
            <span className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3 [&>*]:shrink-0">
              <span className="h-4 w-2/5 self-end rounded-full bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]" />
              <span className="mt-1 h-1.5 w-11/12 rounded-full bg-hover" />
              <span className="h-1.5 w-3/4 rounded-full bg-hover" />
              <span className="flex h-5 w-1/2 items-center gap-1.5 rounded-full border border-line px-2">
                <span className="size-1.5 rounded-full bg-primary" />
                <span className="h-1 flex-1 rounded-full bg-hover" />
              </span>
            </span>
          </motion.button>
        ))}
      </div>

      {/* The keyboard lights up under real key presses, so a touch screen has no use for it. */}
      <div aria-hidden="true" className="flex flex-col items-center gap-1 select-none pointer-coarse:hidden">
        {ROWS.map((row, r) => (
          <div key={row[0]} className="flex gap-1" style={{ paddingLeft: r === 3 ? 0 : r * 10 }}>
            {r === 3 && <Key k="Ctrl" lit={!!lit} wide />}
            {row.map((k) => (
              <Key key={k} k={k} lit={lit === k} />
            ))}
          </div>
        ))}
      </div>

      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-[12.5px] text-fg-3">
        {pills.map((p) => (
          <li
            key={p.keys}
            className={`flex items-center gap-1.5 transition-colors duration-200 ${p.on ? "text-fg" : ""}`}
          >
            <kbd className="rounded border border-line px-1 font-mono text-[11px]">Ctrl</kbd>
            <kbd className="rounded border border-line px-1 font-mono text-[11px]">{p.keys}</kbd>
            {p.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Key({ k, lit, wide = false }: { k: string; lit: boolean; wide?: boolean }) {
  return (
    <span
      className={`grid h-7 place-items-center rounded-md border font-mono text-[10.5px] transition-[background-color,border-color,color,translate] duration-150 ${wide ? "w-12" : "w-7"} ${lit ? "translate-y-px border-[color-mix(in_srgb,var(--primary)_70%,transparent)] bg-[color-mix(in_srgb,var(--primary)_28%,transparent)] text-fg" : "border-line bg-[color-mix(in_srgb,var(--fg)_3%,transparent)] text-fg-3 shadow-[inset_0_-1px_0_rgba(255,255,255,.05)]"}`}
    >
      {k}
    </span>
  );
}
