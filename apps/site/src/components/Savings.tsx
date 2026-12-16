"use client";

import {
  animate,
  frame,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  useVelocity,
} from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getLocale, t } from "@/i18n/generated";
import { GAP, TITLE } from "@/lib/layout";
import { COMPARATIVO_URL } from "@/lib/links";
import { PET_H, PET_W, Pet } from "./Pet";
import { Wrap } from "./Section";

// Measured numbers from the README ("How much it saves"); never round them up for effect.
// One square per 100 tokens: the terminal's 615 make a tower, and Facet's 19 are exactly one row of it.
const TERMINAL = 61_500;
const FACET = 1_900;
const CELLS = TERMINAL / 100;
const COLS = FACET / 100;
const ROWS = Math.ceil(CELLS / COLS);
// The pet is drawn this many squares wide, under a tower that is 19.
const PET_COLS = 13;
// How flat the whole load presses it. What it loses in height it gains in width, up to the tower's own.
const FLAT = 0.36;
const WIDE = 1.6;
// A fixed scatter per square, so scrolling back rebuilds the very same tower.
const noise = (i: number) => {
  const x = Math.sin(i * 127.1) * 43758.5453;
  return x - Math.floor(x);
};
const widthAt = (tall: number) => 1 + ((1 - tall) / (1 - FLAT)) * (WIDE - 1);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Claude's pet with every token it gets before the question on its head; scrolling takes off what Facet leaves out. */
export function Savings() {
  const s = t.components.savings;
  const tag = getLocale() === "pt" ? "pt-BR" : "en-US";
  const usd = (n: number) => n.toLocaleString(tag, { style: "currency", currency: "USD" });
  const num = (n: number) => `~${n.toLocaleString(tag)}`;
  const reduced = useReducedMotion();
  const track = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pet = useRef<HTMLDivElement>(null);
  const [fell, setFell] = useState(false);
  const [scale, setScale] = useState(1);
  const { scrollYProgress } = useScroll({ target: track, offset: ["start start", "end end"] });
  const fall = useTransform(scrollYProgress, (v) => clamp((v - 0.1) / 0.7));
  // The load flattens the pet, and it fills out again as the load goes: slowly at first, as it is still
  // carrying most of it. The spring gives the body some wobble, and a stretch past its height at the end.
  const height = useSpring(
    useTransform(fall, (v) => FLAT + (1 - FLAT) * v ** 1.5),
    { duration: 600, bounce: 0.55 },
  );
  const width = useTransform(height, widthAt);
  // Rid of it all, it hops, in squares; the row on its head flies higher and lands after it.
  const hop = useMotionValue(0);
  const toss = useMotionValue(0);
  const [cheer, setCheer] = useState(0);
  const [step, setStep] = useState(0);
  const lift = useTransform(hop, (v) => -v * step);
  useEffect(() => {
    if (!fell || reduced) return;
    setCheer((c) => c + 1);
    // Up slowing down, down speeding up: what gravity does.
    const ease = ["easeOut", "easeIn", "easeOut", "easeIn"] as const;
    const runs = [
      animate(hop, [0, 3.5, 0, 0.8, 0], { duration: 0.8, times: [0, 0.32, 0.62, 0.8, 1], ease: [...ease] }),
      // Kept in the air by little bumps while the pet cheers under it (2.4 s, see mascot.ts), then down.
      animate(toss, [0, 8, 2, 4, 2, 3, 2, 0], {
        duration: 2.9,
        times: [0, 0.13, 0.26, 0.38, 0.5, 0.62, 0.84, 1],
        ease: ["easeOut", "easeIn", "easeOut", "easeIn", "easeOut", "easeIn", "easeIn"],
      }),
    ];
    return () => {
      for (const run of runs) run.stop();
      hop.set(0);
      toss.set(0);
    };
  }, [fell, reduced, hop, toss]);
  // The tower leans against the scroll, like anything tall being moved.
  const sway = useSpring(
    useTransform(useVelocity(scrollYProgress), (v) => Math.max(-1, Math.min(1, v * 1.5))),
    { duration: 700, bounce: 0.5 },
  );
  // From the pet's feet to the top of its head, as a share of its canvas: hats come and go with the season.
  const head = useRef(0.6);

  const draw = useCallback(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const dpr = Math.min(2, devicePixelRatio);
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const petCells = PET_COLS * (PET_H / PET_W);
    // Sized so tower and pet fill the height, with room on the sides for it to lean and shed.
    const step = Math.min(h / (ROWS + petCells * head.current * FLAT + 0.5), w / (COLS + 5));
    setScale((step * PET_COLS) / PET_W);
    setStep(step);
    const size = step * 0.84;
    const css = getComputedStyle(el);
    const fg = css.getPropertyValue("--fg");
    const down = reduced ? 1 : fall.get();
    const tall = reduced ? 1 : height.get();
    const lean = reduced ? 0 : sway.get();
    const base = h - petCells * step * head.current * tall;
    const thrown = toss.get() * step;
    const left = (w - COLS * step) / 2;
    for (let i = CELLS - 1; i >= 0; i--) {
      const row = Math.floor(i / COLS);
      const up = row / ROWS;
      // The bend grows with the height; a little of it is always there, so it never looks safe.
      const bend = (Math.sin(up * 4.2) * 0.35 + lean * up * up * 5) * step * (1 - down * 0.6);
      const x = left + (i % COLS) * step + bend;
      const y = base - (row + 1) * step - (row === 0 ? thrown : 0);
      if (row === 0) {
        // The row that stays takes Claude's colour as the rest goes.
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = fg;
        ctx.fillRect(x, y, size, size);
        ctx.globalAlpha = clamp((down - 0.55) / 0.3);
        ctx.fillStyle = css.getPropertyValue("--primary");
        ctx.fillRect(x, y, size, size);
        continue;
      }
      // The top goes first, each square a little out of step with its neighbours.
      const k = clamp((down - (1 - up) * 0.55 - noise(i) * 0.15) / 0.3);
      if (k >= 1) continue;
      const side = (i % COLS) / (COLS - 1) - 0.5 + (noise(i + 999) - 0.5) * 0.8;
      ctx.fillStyle = fg;
      ctx.globalAlpha = (0.24 + noise(i + 77) * 0.28) * (1 - k ** 3);
      ctx.save();
      ctx.translate(
        x + size / 2 + side * k * step * COLS * 0.9,
        y + size / 2 - Math.sin(k * 2.2) * step * 2 + k * k * h * 0.75,
      );
      ctx.rotate((noise(i + 500) - 0.5) * k * 7);
      ctx.fillRect(-size / 2, -size / 2, size, size);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    setFell(down > 0.68);
  }, [fall, height, sway, toss, reduced]);

  // Several of these move in the same frame, and one drawing serves them all.
  const redraw = useCallback(() => frame.render(draw), [draw]);
  useMotionValueEvent(fall, "change", redraw);
  useMotionValueEvent(height, "change", redraw);
  useMotionValueEvent(sway, "change", redraw);
  useMotionValueEvent(toss, "change", redraw);
  useEffect(() => {
    const sprite = pet.current?.querySelector("canvas");
    const px = sprite?.getContext("2d")?.getImageData(0, 0, sprite.width, sprite.height).data;
    if (sprite && px) {
      const first = px.findIndex((v, i) => i % 4 === 3 && v > 0);
      if (first >= 0) head.current = 1 - Math.floor(first / 4 / sprite.width) / sprite.height;
    }
    if (!canvas.current) return;
    const ro = new ResizeObserver(draw);
    ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [draw]);

  return (
    <section data-agent="claude" className={GAP}>
      <div ref={track} className="h-[300vh] motion-reduce:h-auto">
        <div className="sticky top-14 h-[calc(100svh-56px)] overflow-x-clip py-6 sm:py-10">
          <Wrap className="flex h-full flex-col lg:grid lg:grid-cols-12 lg:gap-8">
            <div className="lg:col-span-6 lg:self-center">
              <h2 className={`${TITLE} max-w-[14ch]`}>{s.title}</h2>
              <div className="mt-6 grid sm:mt-12">
                <Figure shown={!fell} value={num(TERMINAL)} label={s.before} />
                <Figure shown={fell} value={num(FACET)} label={s.after} accent />
              </div>
              <p className="mt-4 text-sm text-muted sm:mt-8">{s.square}</p>
            </div>
            <div aria-hidden="true" className="relative mt-4 min-h-0 flex-1 lg:col-span-6 lg:mt-0">
              {/* Wider than its column, so what falls off isn't cut at the edge. */}
              <canvas ref={canvas} className="absolute inset-y-0 -left-[25%] h-full w-[150%]" />
              <motion.div style={{ y: lift }} className="absolute inset-0">
                <div
                  className="absolute bottom-0 left-1/2 origin-bottom"
                  style={{ width: PET_W, height: PET_H, marginLeft: -PET_W / 2, transform: `scale(${scale})` }}
                >
                  <motion.div
                    ref={pet}
                    style={{ scaleX: width, scaleY: height }}
                    className="origin-bottom motion-reduce:transform-none!"
                  >
                    <Pet agent="claude" cheer={cheer} className="h-[66px] w-[78px]" />
                  </motion.div>
                </div>
              </motion.div>
            </div>
          </Wrap>
        </div>
      </div>
      <Wrap className="grid gap-x-8 gap-y-6 pt-12 sm:pt-16 lg:grid-cols-12 lg:items-end">
        <p className="max-w-[36ch] text-pretty text-2xl leading-[1.35] tracking-[-0.02em] sm:text-3xl sm:leading-[1.35] lg:col-span-7">
          {s.code({ a: usd(0.08), b: usd(0.2), c: usd(0.74), d: usd(1.28) })}
        </p>
        <div className="max-w-[46ch] text-muted lg:col-span-5 lg:pb-1.5">
          <p className="text-pretty">{s.codeNote}</p>
          <a
            href={COMPARATIVO_URL}
            className="mt-1 inline-block py-2 underline decoration-line underline-offset-4 hover:text-fg"
          >
            {s.method}
          </a>
        </div>
      </Wrap>
    </section>
  );
}

/** The two figures share a place and trade it: one leaves upwards as the other comes up from below. */
function Figure({ shown, value, label, accent }: { shown: boolean; value: string; label: string; accent?: boolean }) {
  return (
    <p
      aria-hidden={!shown}
      className={`transition-[opacity,translate] duration-300 ease-[var(--ease)] [grid-area:1/1] motion-reduce:translate-y-0 ${shown ? "" : `opacity-0 ${accent ? "translate-y-4" : "-translate-y-4"}`}`}
    >
      <span
        className={`block text-6xl font-semibold leading-none tracking-[-0.05em] tabular-nums sm:text-8xl ${accent ? "text-primary" : ""}`}
      >
        {value}
      </span>
      <span className="mt-3 block text-muted sm:text-lg">{label}</span>
    </p>
  );
}
