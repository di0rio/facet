"use client";

import { Columns2, Minus, PanelLeft, Search, Square, SquarePen, X } from "lucide-react";
import {
  animate,
  type MotionStyle,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent } from "@/lib/agents";
import { AgentLogo } from "./AgentLogo";
import { Pet } from "./Pet";
import { type Answer, Thread } from "./Thread";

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
const START: Panes = { panes: AGENTS.slice(0, 3).map((agent, id) => ({ id, agent })), focus: 0, next: 3 };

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
 * The app's window with three agents at work and room for a fourth. The six pets drop onto its top
 * edge; clicking one opens that agent in the focused pane. The window leans back, and stands up as
 * the page scrolls or at the first touch.
 * The chats are samples and carry no model, usage or price: those would be invented numbers.
 */
export function Stage() {
  const m = t.components.mock;
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref);
  const reduced = useReducedMotion();
  const [live, setLive] = useState(false);
  const [s, setS] = useState(START);
  const [answer, setAnswer] = useState<Answer>(null);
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
    setLive(true);
    setInstant(false);
    setS((cur) => apply(cur, key));
  };
  const { scrollY } = useScroll();
  // The scroll drives the window directly; a touch stands it up with a spring. Whichever is further wins.
  const touched = useSpring(0, { duration: 450, bounce: 0 });
  const flat = useTransform(() => Math.max(touched.get(), Math.min(1, Math.max(0, scrollY.get() / 360))));
  useEffect(() => {
    if (live) touched.set(1);
  }, [live, touched]);
  const { style: thrown, bar } = useThrow(!!reduced, () => setLive(true));
  const transition = instant || reduced ? { duration: 0 } : ({ type: "spring", duration: 0.35, bounce: 0 } as const);

  return (
    <div
      ref={ref}
      className="stage"
      data-live={live || undefined}
      data-seen={seen || undefined}
      data-instant={instant || undefined}
    >
      {/* Capture, so the press that stands the window up still reaches the button under it. */}
      <motion.div style={thrown} className="stage-carry">
        <motion.div
          className="stage-plane"
          style={{ "--flat": flat } as MotionStyle}
          onClickCapture={() => setLive(true)}
          onFocusCapture={() => setLive(true)}
        >
          <div className="flex justify-between px-2 sm:justify-end sm:gap-3 sm:px-6">
            {AGENTS.map((a, i) => (
              <Percher key={a} agent={a} i={i} onPick={() => act(String(i + 1))} />
            ))}
          </div>
          <div className="overflow-hidden rounded-xl border border-line bg-bg text-sm">
            <div {...bar} className="stage-bar flex h-10 items-center gap-3 border-b border-line px-4 text-muted">
              <PanelLeft className="size-4" />
              <Search className="size-4" />
              <span className="mr-auto">{m[focused.agent]}</span>
              <button
                type="button"
                aria-label={m.add}
                title={`${m.add} (T)`}
                disabled={s.panes.length >= MAX}
                onClick={() => act("T")}
                className="press -m-2 hidden p-2 hover:text-fg disabled:opacity-40 md:block"
              >
                <Columns2 className="size-4" />
              </button>
              <Minus className="size-4" />
              <Square className="size-3.5" />
              <X className="size-4" />
            </div>
            <div className="grid h-[600px] md:grid-cols-[220px_1fr]">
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
                        {s.panes.length > 1 && (
                          <button
                            type="button"
                            aria-label={m.close}
                            title={`${m.close} (W)`}
                            onClick={() => {
                              setInstant(false);
                              setS((cur) => apply({ ...cur, focus: p.id }, "W"));
                            }}
                            className="press -my-2 -mr-2 ml-auto hidden p-2.5 hover:text-fg md:block"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </p>
                      <div className="min-h-0 flex-1 overflow-hidden">
                        <Thread key={p.agent} agent={p.agent} answer={answer} onAnswer={setAnswer} />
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
        </motion.div>
      </motion.div>
    </div>
  );
}

// The window starts out glued to the hand and resists more the further it goes, never past PULL.
// `unband` undoes it, so a window caught on its way back starts from where it is.
const PULL = 480;
const band = (o: number) => (o * PULL) / (PULL + Math.abs(o));
const unband = (v: number) => (v * PULL) / (PULL - Math.abs(v));

/** Grab the window by its bar, as on a desktop: it comes along, and let go it swings home at the speed it had. */
function useThrow(reduced: boolean, onGrab: () => void) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, (v) => v * 0.012);
  const grab = useRef({ x: 0, y: 0 });
  const bar = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      // Touch keeps scrolling the page, and the bar's own buttons stay buttons.
      if (reduced || e.button || e.pointerType !== "mouse" || (e.target as Element).closest("button")) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      x.stop();
      y.stop();
      grab.current = { x: e.clientX - unband(x.get()), y: e.clientY - unband(y.get()) };
      onGrab();
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      x.set(band(e.clientX - grab.current.x));
      y.set(band(e.clientY - grab.current.y));
    },
    onLostPointerCapture: () => {
      for (const v of [x, y])
        animate(v, 0, { type: "spring", duration: 0.55, bounce: 0.25, velocity: v.getVelocity() });
    },
  };
  return { style: { x, y, rotate }, bar };
}

/** A pet on the window's edge: it drops in, hops when picked, and is the button for its agent. */
function Percher({ agent, i, onPick }: { agent: Agent; i: number; onPick: () => void }) {
  const [cheer, setCheer] = useState(0);
  return (
    <button
      type="button"
      data-agent={agent}
      aria-label={t.components.mock.switchTo({ agent: AGENT_NAMES[agent] })}
      onClick={() => {
        setCheer((c) => c + 1);
        onPick();
      }}
      style={{ "--i": i } as CSSProperties}
      className="percher relative h-11 w-13 sm:h-[66px] sm:w-[78px]"
    >
      <span aria-hidden="true" className="percher-name absolute inset-x-0 bottom-full text-center text-xs text-fg">
        {AGENT_NAMES[agent]}
      </span>
      <span className="block h-[66px] w-[78px] origin-top-left max-sm:scale-[0.667]">
        <Pet agent={agent} cheer={cheer} className="h-[66px] w-[78px]" />
      </span>
    </button>
  );
}
