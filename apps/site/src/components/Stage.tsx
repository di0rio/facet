"use client";

import { Minus, PanelLeft, Search, Square, SquarePen, X } from "lucide-react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent } from "@/lib/agents";
import { AgentLogo } from "./AgentLogo";
import { Pet } from "./Pet";
import { Thread } from "./Thread";

// Pane grid areas by count: one chat, a vertical split, the right half split again, then 2×2.
const AREAS = [
  ["1 / 1 / 3 / 3"],
  ["1 / 1 / 3 / 2", "1 / 2 / 3 / 3"],
  ["1 / 1 / 3 / 2", "1 / 2 / 2 / 3", "2 / 2 / 3 / 3"],
  ["1 / 1 / 2 / 2", "1 / 2 / 2 / 3", "2 / 1 / 3 / 2", "2 / 2 / 3 / 3"],
];
const MAX = AREAS.length;
// Agents still busy in the sample chats; their pets work at a keyboard, as in the app.
const BUSY: ReadonlySet<Agent> = new Set<Agent>(["codex", "cursor"]);

type Pane = { id: number; agent: Agent };
type Panes = { panes: Pane[]; focus: number; next: number };
const START: Panes = { panes: AGENTS.slice(0, MAX).map((agent, id) => ({ id, agent })), focus: 0, next: MAX };

/** What Ctrl+key does to the panes in the app (web/src/App.tsx): T adds one, W closes, 1–6 switch. */
function apply(s: Panes, key: string): Panes {
  if (key === "T") {
    if (s.panes.length >= MAX) return s;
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

/**
 * The app's window with four agents at work, laid back in perspective and running off the page. It
 * is live: one click swings it flat, and then panes open, close and change agent as in the app.
 * The chats are samples and carry no model, usage or price: those would be invented numbers.
 */
export function Stage() {
  const m = t.components.mock;
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref);
  const reduced = useReducedMotion();
  const [live, setLive] = useState(false);
  const [s, setS] = useState(START);
  // A pressed key answers at once, as in the app; only clicks animate.
  const [instant, setInstant] = useState(false);
  const focused = s.panes.find((p) => p.id === s.focus) ?? s.panes[0];

  useEffect(() => {
    if (!live || !seen) return;
    const down = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.repeat) return;
      const key = e.key.toUpperCase();
      if (!/^[TW1-6]$/.test(key)) return;
      setInstant(true);
      setS((cur) => apply(cur, key));
    };
    addEventListener("keydown", down);
    return () => removeEventListener("keydown", down);
  }, [live, seen]);

  const act = (key: string) => {
    setInstant(false);
    setS((cur) => apply(cur, key));
  };
  const transition = instant || reduced ? { duration: 0 } : ({ type: "spring", duration: 0.35, bounce: 0 } as const);

  return (
    <div
      ref={ref}
      className="stage"
      data-live={live || undefined}
      data-seen={seen || undefined}
      data-instant={instant || undefined}
    >
      <div className="stage-plane" inert={!live}>
        <div className="overflow-hidden rounded-xl border border-line bg-bg text-sm">
          <div className="flex h-10 items-center gap-3 border-b border-line px-4 text-muted">
            <PanelLeft className="size-4" />
            <Search className="size-4" />
            <span className="mr-auto">{m[focused.agent]}</span>
            <Minus className="size-4" />
            <Square className="size-3.5" />
            <X className="size-4" />
          </div>
          <div className="grid h-[680px] md:grid-cols-[220px_1fr]">
            <div className="hidden flex-col gap-1 border-r border-line p-3 md:flex">
              <span className="mb-3 flex items-center gap-2 px-2 py-1.5">
                <SquarePen className="size-4" /> {m.newChat}
              </span>
              {AGENTS.map((a) => (
                <button
                  key={a}
                  type="button"
                  data-agent={a}
                  aria-pressed={a === focused.agent}
                  onClick={() => act(String(AGENTS.indexOf(a) + 1))}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-muted hover:text-fg aria-pressed:bg-fill aria-pressed:text-fg"
                >
                  <AgentLogo id={a} className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate">{m[a]}</span>
                </button>
              ))}
            </div>
            {/* Panes meet at a hairline, as in the app: the gap shows the line colour through. */}
            <div className="grid min-h-0 grid-cols-1 grid-rows-2 gap-px bg-line md:grid-cols-2">
              {s.panes.map((p, i) => (
                <motion.div
                  key={p.id}
                  layout={live}
                  data-agent={p.agent}
                  onPointerDown={() => setS((cur) => ({ ...cur, focus: p.id }))}
                  initial={live ? { opacity: 0 } : false}
                  animate={{ opacity: 1 }}
                  transition={transition}
                  style={{ "--area": AREAS[s.panes.length - 1][i] } as CSSProperties}
                  className="flex min-h-0 min-w-0 flex-col bg-bg p-4 text-fg max-md:nth-[n+3]:hidden md:[grid-area:var(--area)]"
                >
                  <motion.div layout="position" transition={transition} className="flex min-h-0 flex-1 flex-col">
                    <p className="mb-4 flex shrink-0 items-center gap-2 text-xs text-muted">
                      <AgentLogo id={p.agent} className="size-3.5 text-primary" />
                      {AGENT_NAMES[p.agent]}
                    </p>
                    <div className="min-h-0 flex-1 overflow-hidden">
                      <Thread key={p.agent} agent={p.agent} />
                    </div>
                  </motion.div>
                  <motion.div
                    layout="position"
                    transition={transition}
                    className={`relative mt-3 shrink-0 rounded-lg border bg-card px-3 py-2.5 text-muted ${p.id === s.focus ? "border-primary" : "border-line"}`}
                  >
                    <Pet
                      key={p.agent}
                      agent={p.agent}
                      px={2}
                      mode={BUSY.has(p.agent) ? "working" : undefined}
                      className="absolute right-3 bottom-full h-11 w-13"
                    />
                    {m.ask({ agent: AGENT_NAMES[p.agent] })}
                  </motion.div>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
        {/* Not on phones: two panes fit there, and these could act on one that is out of sight. */}
        <div className="stage-actions mt-4 hidden flex-wrap items-center md:flex gap-2">
          <Action keys="T" onClick={() => act("T")} disabled={s.panes.length >= MAX}>
            {m.add}
          </Action>
          <Action keys="W" onClick={() => act("W")} disabled={s.panes.length <= 1}>
            {m.close}
          </Action>
          <Action keys="1–6" onClick={() => act(String(((AGENTS.indexOf(focused.agent) + 1) % AGENTS.length) + 1))}>
            {m.change}
          </Action>
        </div>
      </div>
      <button
        type="button"
        inert={live}
        onClick={() => setLive(true)}
        className="stage-try absolute inset-0 z-10 grid w-full place-items-center md:top-[200px]"
      >
        <span className="rounded-lg border border-line bg-card px-4 py-2.5 text-sm font-medium">{m.try}</span>
      </button>
    </div>
  );
}

function Action({
  keys,
  onClick,
  disabled,
  children,
}: {
  keys: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="press flex h-8 items-center gap-2 rounded-lg bg-fill px-3 text-sm disabled:opacity-50"
    >
      {children}
      <kbd className="font-mono text-xs text-muted pointer-coarse:hidden">Ctrl+{keys}</kbd>
    </button>
  );
}
