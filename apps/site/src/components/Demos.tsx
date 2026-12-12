"use client";

import { Check, FileDiff, RotateCcw, SquareTerminal, X } from "lucide-react";
import {
  AnimatePresence,
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { getLocale, t } from "@/i18n/generated";
import { AgentLogo } from "./AgentLogo";

const EASE = [0.22, 1, 0.36, 1] as const;
const SPRING = { type: "spring", stiffness: 380, damping: 32 } as const;

// The README's Chat-mode measurement (Opus): fixed context sent on every turn.
const TERMINAL = 61_500;
const FACET = 1_900;

const fmt = (n: number) => n.toLocaleString(getLocale() === "pt" ? "pt-BR" : "en-US");

/** Terminal against Facet: the fixed context of a Chat turn, as a bar that drops when you switch. */
export function ContextDemo() {
  const f = t.components.features;
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.7 });
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<"terminal" | "facet">("terminal");
  const touched = useRef(false);

  // The first time it is seen it flips to Facet by itself, so the drop shows without a click.
  useEffect(() => {
    if (!seen || touched.current) return;
    const id = setTimeout(() => setMode("facet"), 1100);
    return () => clearTimeout(id);
  }, [seen]);

  const mv = useMotionValue(TERMINAL);
  useEffect(() => {
    const c = animate(
      mv,
      mode === "terminal" ? TERMINAL : FACET,
      reduced ? { duration: 0 } : { duration: 1.1, ease: EASE },
    );
    return () => c.stop();
  }, [mode, reduced, mv]);
  const label = useTransform(mv, (v) => `~${fmt(Math.round(v / 100) * 100)}`);
  const width = useTransform(mv, (v) => `${Math.max(1.2, (v / TERMINAL) * 100)}%`);

  const pick = (m: "terminal" | "facet") => {
    touched.current = true;
    setMode(m);
  };
  const lean = mode === "facet";

  return (
    <div ref={ref} className="absolute inset-0 flex flex-col px-6 pb-7 sm:px-8 sm:pb-8">
      <div className="relative grid w-fit grid-cols-2 rounded-xl bg-hover p-0.5 text-[13px] [&>button]:px-4">
        {(["terminal", "facet"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => pick(m)}
            className="relative z-[1] flex items-center justify-center gap-2 rounded-[10px] py-1.5 text-fg-3 transition-colors aria-pressed:text-fg"
          >
            {mode === m && (
              <motion.span
                layoutId="ctx-pill"
                transition={SPRING}
                className="absolute inset-0 -z-[1] rounded-[10px] bg-[color-mix(in_srgb,var(--fg)_12%,transparent)] shadow-[inset_0_1px_0_rgba(255,255,255,.06)]"
              />
            )}
            {m === "terminal" ? (
              <SquareTerminal aria-hidden="true" className="size-4" />
            ) : (
              // The app's mark loses its colours when not picked, like an inactive tab.
              <Image
                src="/mark.svg"
                alt=""
                width={16}
                height={16}
                className={`size-4 transition-[filter,opacity] ${lean ? "" : "opacity-60 grayscale"}`}
              />
            )}
            {m === "terminal" ? f.terminal : "Facet"}
          </button>
        ))}
      </div>
      <motion.p className="mt-auto pt-6 font-serif text-[clamp(4rem,9vw,6.5rem)] leading-[0.9] tracking-[-0.02em] tabular-nums">
        {label}
      </motion.p>
      <p className="mt-3 max-w-[32ch] text-[13px] leading-snug text-fg-3">{f.perTurn}</p>
      <div className="mt-6 h-3 overflow-hidden rounded-full bg-hover">
        <motion.div
          style={{ width }}
          className="h-full rounded-full bg-[linear-gradient(90deg,var(--rim-1),var(--primary))] shadow-[0_0_16px_var(--rim-spot)]"
        />
      </div>
      <p className="mt-7 text-[11px] font-medium uppercase tracking-[0.14em] text-fg-3">{f.left}</p>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {[f.mcp, f.plugins, f.files].map((x, i) => (
          <motion.li
            key={x}
            animate={{ opacity: lean ? 0.35 : 1, scale: lean ? 0.96 : 1 }}
            transition={{ delay: lean ? i * 0.08 : 0, duration: 0.4, ease: EASE }}
            className={`rounded-full border border-line px-2.5 py-1 text-[12px] ${lean ? "line-through" : ""}`}
          >
            {x}
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

const TITLE = "Edit · src/parse.ts";

/** Code mode's permission card. Answer it and it folds into a one-line receipt, as in the app. */
export function PermissionDemo() {
  const m = t.components.mock;
  const [answer, setAnswer] = useState<"ask" | "allowed" | "denied">("ask");
  return (
    <div className="absolute inset-0 pl-6 sm:pl-8">
      <motion.div
        layout
        transition={SPRING}
        data-agent="claude"
        style={{ height: answer === "ask" ? "100%" : "auto" }}
        className="flex flex-col overflow-hidden rounded-tl-2xl border border-r-0 border-b-0 border-line bg-bg text-[13px] shadow-[-24px_-8px_60px_-30px_rgba(0,0,0,.6)]"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          {answer === "ask" ? (
            <motion.div
              key="ask"
              className="flex h-full flex-col"
              initial={{ opacity: 0, filter: "blur(4px)" }}
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, filter: "blur(4px)" }}
              transition={{ duration: 0.25 }}
            >
              <p className="px-5 pt-5 text-[12px] text-fg-3">{m.asks({ agent: "Claude" })}</p>
              <p className="flex items-center gap-2 px-5 pt-1.5 pb-4 font-mono text-[14px] text-fg">
                <FileDiff className="size-3.5 text-primary" /> {TITLE}
              </p>
              {/* Illustrative lines: the shape of the app's diff, not a real change. */}
              <div className="border-y border-line bg-[color-mix(in_srgb,var(--fg)_2%,transparent)] py-3 font-mono text-[12.5px] leading-7">
                <p className="bg-rose-500/10 px-5 text-rose-300/90">- if (!line) return null;</p>
                <p className="bg-emerald-500/10 px-5 text-emerald-300/90">+ if (!line?.trim()) return null;</p>
                <p className="px-5 text-fg-3">&nbsp; return tokens(line);</p>
              </div>
              <div className="mt-auto flex gap-2.5 p-5">
                <button
                  type="button"
                  onClick={() => setAnswer("allowed")}
                  className="rounded-lg bg-fg px-4 py-2 text-[13px] font-medium text-bg transition-transform active:scale-[.94]"
                >
                  {m.allow}
                </button>
                <button
                  type="button"
                  onClick={() => setAnswer("denied")}
                  className="rounded-lg bg-hover px-4 py-2 text-[13px] text-fg-2 transition-[transform,color] hover:text-fg active:scale-[.94]"
                >
                  {m.deny}
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="receipt"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="flex h-14 items-center gap-2.5 px-5"
            >
              {answer === "allowed" ? (
                <Check className="size-4 text-emerald-400" />
              ) : (
                <X className="size-4 text-rose-400" />
              )}
              <span className="truncate text-fg-2">
                {answer === "allowed" ? m.allowed({ title: TITLE }) : m.denied({ title: TITLE })}
              </span>
              <button
                type="button"
                onClick={() => setAnswer("ask")}
                aria-label={m.again}
                title={m.again}
                className="ml-auto grid size-7 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-hover hover:text-fg"
              >
                <RotateCcw className="size-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

/** Claude's model aliases and effort levels, as in the app's picker; the top level is Ultracode. */
export function ModelDemo() {
  const m = t.components.mock;
  const models = [m.default, "Fable", "Opus", "Sonnet", "Haiku"];
  // Each model's art, after the Claude Console's model cards.
  const art = [
    { bg: "#d8d2c6", src: "" },
    { bg: "#6daeed", src: "/models/fable.svg" },
    { bg: "#f39f78", src: "/models/opus.svg" },
    { bg: "#f1eee7", src: "/models/sonnet.svg" },
    { bg: "#bcd0ca", src: "/models/haiku.svg" },
  ];
  // Default has no art: the Claude mark sits on a tile of its own, so all five marks share one shape.
  const mark = (i: number, size: string) =>
    art[i].src ? (
      <Image src={art[i].src} alt="" width={64} height={64} className={`${size} shrink-0 rounded-[5px]`} />
    ) : (
      <span className={`${size} grid shrink-0 place-items-center rounded-[5px]`} style={{ background: art[i].bg }}>
        <AgentLogo id="claude" className="size-3/5" />
      </span>
    );
  const efforts = [m.default, m.low, m.medium, m.high, "xhigh", "Ultracode"];
  const last = efforts.length - 1;
  const [model, setModel] = useState(2);
  const [effort, setEffort] = useState(3);
  const [rings, setRings] = useState(0);
  const still = useReducedMotion();
  const ultra = effort === last;
  const frac = effort / last;

  const setLevel = (i: number) => {
    // Only stepping onto Ultracode rings the knob: the moment it is picked gets the delight.
    if (i === last && effort !== last) setRings((r) => r + 1);
    setEffort(i);
  };

  return (
    <div
      data-agent="claude"
      data-ultra={ultra || undefined}
      className="absolute inset-0 grid grid-rows-[auto_1fr] gap-6 px-6 pb-7 sm:grid-cols-[minmax(0,190px)_minmax(0,1fr)] sm:grid-rows-1 sm:gap-8 sm:px-8 sm:pb-8"
    >
      <div role="radiogroup" aria-label={m.model} className="flex flex-col gap-0.5">
        <motion.div
          aria-hidden="true"
          animate={{ backgroundColor: art[model].bg }}
          transition={{ duration: 0.24, ease: EASE }}
          className="relative mb-2.5 grid h-[72px] place-items-center overflow-hidden rounded-xl"
        >
          <AnimatePresence initial={false}>
            <motion.span
              key={model}
              initial={{ opacity: 0, scale: still ? 1 : 0.92, y: still ? 0 : 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: still ? 1 : 1.04, transition: { duration: 0.12, ease: EASE } }}
              transition={{ duration: 0.24, ease: EASE }}
              className="absolute"
            >
              {mark(model, "size-14")}
            </motion.span>
          </AnimatePresence>
        </motion.div>
        {models.map((name, i) => (
          // biome-ignore lint/a11y/useSemanticElements: a picker row, like the app's menu, not a form radio
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={model === i}
            onClick={() => setModel(i)}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[14px] text-fg-2 transition-[background-color,color,scale] duration-150 ease-out hover:bg-hover active:scale-[.98] aria-checked:bg-hover aria-checked:text-fg"
          >
            <span className="flex items-center gap-2.5">
              {mark(i, "size-5")}
              {name}
            </span>
            {model === i && (
              <motion.span layoutId="model-check" transition={SPRING}>
                <Check className="size-3.5 text-primary" />
              </motion.span>
            )}
          </button>
        ))}
      </div>

      <div className="flex min-w-0 flex-col justify-center gap-10 sm:border-l sm:border-line sm:pl-8">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-fg-3">{m.effort}</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={effort}
              initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
              transition={{ duration: 0.22, ease: EASE }}
              className={`mt-3 font-serif text-[clamp(3.25rem,7vw,5.5rem)] leading-none tracking-[-0.02em] ${ultra ? "ultra-text" : ""}`}
            >
              {efforts[effort]}
            </motion.p>
          </AnimatePresence>
        </div>

        <div className="mt-8">
          <div className="relative h-10">
            <div className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-full bg-hover">
              <motion.div
                animate={{ width: `${frac * 100}%` }}
                transition={SPRING}
                className={`h-full rounded-full ${ultra ? "ultra-fill" : "bg-[linear-gradient(90deg,var(--rim-3),var(--primary))]"}`}
              />
            </div>
            {efforts.map((e, k) => (
              <span
                key={e}
                className="pointer-events-none absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg/30"
                style={{ left: `calc(14px + (100% - 28px) * ${k / last})` }}
              />
            ))}
            <motion.span
              animate={{ left: `calc(14px + (100% - 28px) * ${frac})` }}
              transition={SPRING}
              className={`pointer-events-none absolute top-1/2 size-7 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f2efe9] shadow-[0_2px_10px_rgba(0,0,0,.5)] ${ultra ? "ultra-knob" : ""}`}
            >
              {rings > 0 && <span key={rings} className="ultra-ring absolute inset-0 rounded-full" />}
            </motion.span>
            <input
              type="range"
              min={0}
              max={last}
              step={1}
              value={effort}
              onChange={(e) => setLevel(+e.target.value)}
              aria-label={m.effort}
              aria-valuetext={efforts[effort]}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
