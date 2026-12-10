"use client";

import { Check, FileDiff, RotateCcw, X } from "lucide-react";
import {
  AnimatePresence,
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import { getLocale, t } from "@/i18n/generated";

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
    <div ref={ref} className="rounded-2xl border border-line bg-bg p-4">
      <div className="relative grid grid-cols-2 rounded-xl bg-hover p-0.5 text-[13px]">
        {(["terminal", "facet"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => pick(m)}
            className="relative z-[1] rounded-[10px] py-1.5 text-fg-3 transition-colors aria-pressed:text-fg"
          >
            {mode === m && (
              <motion.span
                layoutId="ctx-pill"
                transition={SPRING}
                className="absolute inset-0 -z-[1] rounded-[10px] bg-[color-mix(in_srgb,var(--fg)_12%,transparent)] shadow-[inset_0_1px_0_rgba(255,255,255,.06)]"
              />
            )}
            {m === "terminal" ? f.terminal : "Facet"}
          </button>
        ))}
      </div>
      <motion.p className="mt-5 font-serif text-5xl leading-none tabular-nums">{label}</motion.p>
      <p className="mt-2 text-[13px] text-fg-3">{f.perTurn}</p>
      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-hover">
        <motion.div
          style={{ width }}
          className="h-full rounded-full bg-[linear-gradient(90deg,var(--rim-1),var(--primary))] shadow-[0_0_16px_var(--rim-spot)]"
        />
      </div>
      <p className="mt-5 text-[11px] font-medium uppercase tracking-[0.14em] text-fg-3">{f.left}</p>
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
    <motion.div
      layout
      transition={SPRING}
      data-agent="claude"
      className="overflow-hidden rounded-2xl border border-line bg-bg text-[13px]"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {answer === "ask" ? (
          <motion.div
            key="ask"
            initial={{ opacity: 0, filter: "blur(4px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, filter: "blur(4px)" }}
            transition={{ duration: 0.25 }}
          >
            <p className="px-3.5 pt-3 text-[12px] text-fg-3">{m.asks({ agent: "Claude" })}</p>
            <p className="flex items-center gap-2 px-3.5 pt-1 pb-2.5 font-mono text-fg">
              <FileDiff className="size-3.5 text-primary" /> {TITLE}
            </p>
            {/* Illustrative lines: the shape of the app's diff, not a real change. */}
            <div className="border-y border-line bg-[color-mix(in_srgb,var(--fg)_2%,transparent)] py-2 font-mono text-[12px] leading-6">
              <p className="bg-rose-500/10 px-3.5 text-rose-300/90">- if (!line) return null;</p>
              <p className="bg-emerald-500/10 px-3.5 text-emerald-300/90">+ if (!line?.trim()) return null;</p>
              <p className="px-3.5 text-fg-3">&nbsp; return tokens(line);</p>
            </div>
            <div className="flex gap-2 p-3">
              <button
                type="button"
                onClick={() => setAnswer("allowed")}
                className="rounded-lg bg-fg px-3.5 py-1.5 text-[12.5px] font-medium text-bg transition-transform active:scale-[.94]"
              >
                {m.allow}
              </button>
              <button
                type="button"
                onClick={() => setAnswer("denied")}
                className="rounded-lg bg-hover px-3.5 py-1.5 text-[12.5px] text-fg-2 transition-[transform,color] hover:text-fg active:scale-[.94]"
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
            className="flex h-11 items-center gap-2.5 px-3.5"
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
  );
}

/** Claude's model aliases and effort levels, as in the app's picker; the top level is Ultracode. */
export function ModelDemo() {
  const m = t.components.mock;
  const models = [m.default, "Fable", "Opus", "Sonnet", "Haiku"];
  const efforts = [m.default, m.low, m.medium, m.high, "xhigh", "Ultracode"];
  const last = efforts.length - 1;
  const [model, setModel] = useState(2);
  const [effort, setEffort] = useState(3);
  const [rings, setRings] = useState(0);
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
      className="grid gap-3 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]"
    >
      <div role="radiogroup" aria-label={m.model} className="rounded-2xl border border-line bg-bg p-1.5">
        <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-fg-3">{m.model}</p>
        {models.map((name, i) => (
          // biome-ignore lint/a11y/useSemanticElements: a picker row, like the app's menu, not a form radio
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={model === i}
            onClick={() => setModel(i)}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13.5px] text-fg-2 transition-colors hover:bg-hover aria-checked:text-fg"
          >
            {name}
            {model === i && (
              <motion.span layoutId="model-check" transition={SPRING}>
                <Check className="size-3.5 text-primary" />
              </motion.span>
            )}
          </button>
        ))}
      </div>

      <div className="rim flex flex-col justify-between rounded-2xl border border-line bg-bg p-5 [--rim-x:50%] [--rim-y:0%]">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-fg-3">{m.effort}</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={effort}
              initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
              transition={{ duration: 0.22, ease: EASE }}
              className={`mt-2 font-serif text-5xl leading-none ${ultra ? "ultra-text" : ""}`}
            >
              {efforts[effort]}
            </motion.p>
          </AnimatePresence>
        </div>

        <div className="mt-8">
          <div className="relative h-8">
            <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-hover">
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
                style={{ left: `calc(10px + (100% - 20px) * ${k / last})` }}
              />
            ))}
            <motion.span
              animate={{ left: `calc(10px + (100% - 20px) * ${frac})` }}
              transition={SPRING}
              className={`pointer-events-none absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f2efe9] shadow-[0_1px_6px_rgba(0,0,0,.45)] ${ultra ? "ultra-knob" : ""}`}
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
          <div className="mt-2 flex justify-between text-[11px] text-fg-3">
            {efforts.map((e, k) => (
              <button
                key={e}
                type="button"
                tabIndex={-1}
                onClick={() => setLevel(k)}
                className={`transition-colors hover:text-fg ${k === effort ? "text-fg" : ""}`}
              >
                {e}
              </button>
            ))}
          </div>
          <p className="mt-4 text-[12px] text-fg-3">{t.components.features.claudeOnly}</p>
        </div>
      </div>
    </div>
  );
}
