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
import { Pet } from "./Pet";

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
    <div ref={ref} className="absolute inset-0 flex flex-col">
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
      <p className="mt-7 text-[13px] font-medium text-fg-3">{f.left}</p>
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
// Illustrative lines: the shape of the app's diff, not a real change.
const DIFF = [
  { n: 12, sign: " ", text: "export function parse(line?: string) {" },
  { n: 13, sign: "-", text: "  if (!line) return null;" },
  { n: 13, sign: "+", text: "  if (!line?.trim()) return null;" },
  { n: 14, sign: " ", text: "  return tokens(line);" },
  { n: 15, sign: " ", text: "}" },
] as const;

/** Code mode's permission card. Answer it and the diff settles into the file as it ends up. */
export function CodeDemo() {
  const m = t.components.mock;
  const [answer, setAnswer] = useState<"ask" | "allowed" | "denied">("ask");
  // The line that loses: the old one when allowed, the new one when denied.
  const gone = answer === "allowed" ? "-" : answer === "denied" ? "+" : null;
  return (
    <div data-agent="claude" className="absolute inset-0 flex flex-col justify-center">
      <div className="overflow-hidden rounded-xl border border-line bg-[color-mix(in_srgb,var(--fg)_2.5%,transparent)]">
        <div className="px-5 pt-4 pb-3.5">
          <p className="text-[12px] text-fg-3">{m.asks({ agent: "Claude" })}</p>
          <p className="mt-1 flex items-center gap-2 font-mono text-[14px] text-fg">
            <FileDiff aria-hidden="true" className="size-3.5 text-primary" /> {TITLE}
          </p>
        </div>
        <div className="border-y border-line py-2.5 font-mono text-[12px] leading-7 sm:text-[12.5px]">
          {DIFF.map((l) => {
            const changed = l.sign !== " ";
            const live = changed && answer === "ask";
            const kept = changed && gone !== null && l.sign !== gone;
            return (
              <motion.div
                key={`${l.n}${l.sign}`}
                initial={false}
                animate={l.sign === gone ? { height: 0, opacity: 0 } : { height: "auto", opacity: 1 }}
                transition={{ duration: 0.45, ease: EASE }}
                className={`grid grid-cols-[2.25rem_1rem_1fr] overflow-hidden px-3 whitespace-pre transition-colors duration-500 ${live ? (l.sign === "-" ? "bg-rose-500/10 text-rose-300/90" : "bg-emerald-500/10 text-emerald-300/90") : kept ? "text-fg" : "text-fg-3"}`}
              >
                <span className="select-none text-right text-fg-3 tabular-nums">{l.n}</span>
                <span className="select-none pl-1.5">{live ? l.sign : " "}</span>
                <span className="overflow-hidden text-ellipsis">{l.text}</span>
              </motion.div>
            );
          })}
        </div>
        <div className="h-[60px] px-5" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            {answer === "ask" ? (
              <motion.div
                key="ask"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="flex h-full items-center gap-2.5"
              >
                <button
                  type="button"
                  onClick={() => setAnswer("allowed")}
                  className="rounded-lg bg-fg px-4 py-2 text-[13px] font-medium text-bg transition-transform duration-150 ease-out active:scale-[.97]"
                >
                  {m.allow}
                </button>
                <button
                  type="button"
                  onClick={() => setAnswer("denied")}
                  className="rounded-lg bg-hover px-4 py-2 text-[13px] text-fg-2 transition-[transform,color] duration-150 ease-out hover:text-fg active:scale-[.97]"
                >
                  {m.deny}
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="receipt"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3, ease: EASE }}
                className="flex h-full items-center gap-2.5 text-[13px]"
              >
                {answer === "allowed" ? (
                  <Check aria-hidden="true" className="size-4 text-emerald-400" />
                ) : (
                  <X aria-hidden="true" className="size-4 text-rose-400" />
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
        </div>
      </div>
    </div>
  );
}

/** Claude's model aliases and effort levels, as in the app's picker; the top level is Ultracode. */
// The pet grows with the model: Haiku small, Sonnet (and the default) mid, Opus and Fable big.
const MODEL_PX = [3, 4, 4, 3, 2];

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
  const [hops, setHops] = useState(0);
  // The row under the pointer (or keyboard focus) gets a detail card, like a model menu's hover card.
  const [peek, setPeek] = useState<number | null>(null);
  const info = [m.infoDefault, m.infoFable, m.infoOpus, m.infoSonnet, m.infoHaiku];
  const ultra = effort === last;
  const frac = effort / last;
  const px = MODEL_PX[model];

  const setLevel = (i: number) => {
    // Only stepping onto Ultracode rings the pet: the moment it is picked gets the delight.
    if (i === last && effort !== last) setRings((r) => r + 1);
    setEffort(i);
  };
  const pick = (i: number) => {
    if (i !== model) setHops((h) => h + 1);
    setModel(i);
  };

  return (
    <div
      data-agent="claude"
      data-ultra={ultra || undefined}
      className="absolute inset-0 grid grid-rows-[auto_1fr] gap-6 sm:grid-cols-[minmax(0,170px)_minmax(0,1fr)] sm:grid-rows-1 sm:gap-8"
    >
      <div
        role="radiogroup"
        aria-label={m.model}
        className="relative z-10 flex flex-col gap-0.5"
        onPointerLeave={() => setPeek(null)}
        onBlur={() => setPeek(null)}
      >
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
            onClick={() => pick(i)}
            onPointerEnter={() => setPeek(i)}
            onFocus={() => setPeek(i)}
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
        <AnimatePresence>
          {/* Rows start under the 72px art tile and its 10px gap, 38px apart. */}
          {peek !== null && (
            <motion.div
              key="peek"
              initial={{ opacity: 0, x: -6, scale: 0.97 }}
              animate={{ opacity: 1, x: 0, scale: 1, top: 82 + peek * 38 }}
              exit={{ opacity: 0, x: -6, scale: 0.97, transition: { duration: 0.12 } }}
              transition={{ type: "spring", stiffness: 500, damping: 36 }}
              className="pointer-events-none absolute left-[calc(100%+12px)] hidden w-60 origin-left rounded-xl border border-line bg-[color-mix(in_srgb,var(--bg)_88%,var(--fg))] p-3.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,.7)] sm:block"
            >
              <p className="flex items-center gap-2 text-[14px] font-medium text-fg">
                {mark(peek, "size-4")}
                {models[peek]}
              </p>
              {info[peek] && <p className="mt-1.5 text-[13px] leading-snug text-fg-2">{info[peek]}</p>}
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-line pt-3 text-[12px]">
                <dt className="text-fg-3">{m.provider}</dt>
                <dd className="text-right text-fg-2">Anthropic</dd>
                <dt className="text-fg-3">{m.runsOn}</dt>
                <dd className="text-right font-mono text-fg-2">claude CLI</dd>
              </dl>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="flex min-w-0 flex-col justify-end gap-5 sm:border-l sm:border-line sm:pl-8">
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-[13px] font-medium text-fg-3">{m.effort}</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={effort}
              initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -8, filter: "blur(6px)" }}
              transition={{ duration: 0.22, ease: EASE }}
              className={`font-serif text-[clamp(2rem,4vw,2.75rem)] leading-none tracking-[-0.02em] ${ultra ? "ultra-text" : ""}`}
            >
              {efforts[effort]}
            </motion.p>
          </AnimatePresence>
        </div>

        {/* The stage: the model sets the pet's size, the effort fills its thought cloud. */}
        <div className="flex min-h-44 items-end gap-1 border-b border-line">
          <div className="relative shrink-0">
            {ultra && (
              <span className="ultra-aura absolute -inset-3 rounded-full bg-[radial-gradient(closest-side,rgba(167,139,250,.45),rgba(217,70,239,.15)_60%,transparent)]" />
            )}
            {rings > 0 && (
              <span
                key={rings}
                className="ultra-ring absolute -bottom-1.5 left-1/2 h-3 w-full -translate-x-1/2 rounded-full"
              />
            )}
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={px}
                initial={{ scale: 0.4, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.4, opacity: 0, transition: { duration: 0.12 } }}
                transition={{ type: "spring", stiffness: 420, damping: 18 }}
                className="relative origin-bottom"
              >
                <Pet
                  agent="claude"
                  px={px}
                  cheer={hops}
                  mode={effort >= 4 ? "working" : effort >= 2 ? "reading" : "idle"}
                />
              </motion.div>
            </AnimatePresence>
          </div>
          <Thought level={effort} ultra={ultra} lift={px * 16} />
        </div>

        <div className="relative h-7">
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-hover">
            <motion.div
              animate={{ width: `${frac * 100}%` }}
              transition={SPRING}
              className={`h-full rounded-full ${ultra ? "ultra-fill" : "bg-[linear-gradient(90deg,var(--rim-3),var(--primary))]"}`}
            />
          </div>
          <motion.span
            animate={{ left: `calc(11px + (100% - 22px) * ${frac})` }}
            transition={SPRING}
            className={`pointer-events-none absolute top-1/2 size-[22px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,.45)] ${ultra ? "ultra-knob" : ""}`}
          />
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
  );
}

// What the pet "thinks" in: code-ish glyphs, reshuffled while it works.
const GLYPHS = "{}<>/*=+#λΣ∂∫≈∴◇01";
const CLOUD = [
  { chars: 0, w: 40, tick: 0 },
  { chars: 3, w: 56, tick: 650 },
  { chars: 8, w: 84, tick: 420 },
  { chars: 15, w: 112, tick: 260 },
  { chars: 24, w: 140, tick: 150 },
  { chars: 40, w: 176, tick: 80 },
];
const scramble = (n: number) =>
  Array.from({ length: n }, () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]).join("");

/** The pet's thought cloud: bigger, fuller and faster the higher the effort; purple on Ultracode. */
function Thought({ level, ultra, lift }: { level: number; ultra: boolean; lift: number }) {
  const { chars, w, tick } = CLOUD[level];
  const reduce = useReducedMotion();
  const [text, setText] = useState("");
  useEffect(() => {
    setText(scramble(chars));
    if (!chars || reduce) return;
    const id = setInterval(() => setText(scramble(chars)), tick);
    return () => clearInterval(id);
  }, [chars, tick, reduce]);
  const tone = ultra ? "border-[#a78bfa]/60 text-[#c4b5fd]" : "border-line text-fg-2";
  return (
    <div
      className="flex min-w-0 flex-col items-start transition-transform duration-300 ease-[var(--ease)]"
      style={{ transform: `translateY(${-lift}px)` }}
    >
      <motion.div
        layout
        animate={{ width: w }}
        transition={{ type: "spring", stiffness: 300, damping: 22 }}
        className={`max-w-full overflow-hidden break-all rounded-[18px] border bg-[color-mix(in_srgb,var(--bg)_80%,transparent)] px-3 py-2 font-mono text-[12px] leading-[18px] ${tone} ${ultra ? "shadow-[0_0_28px_rgba(167,139,250,.35)]" : ""}`}
      >
        {chars ? text || "\u00a0" : "…"}
      </motion.div>
      <span className={`mt-1 ml-1 size-2.5 rounded-full border ${tone}`} />
      <span className={`mt-0.5 size-1.5 rounded-full border ${tone}`} />
    </div>
  );
}
