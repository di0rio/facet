"use client";

import { useInView, useReducedMotion } from "motion/react";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { getLocale, t } from "@/i18n/generated";
import { GAP, TITLE } from "@/lib/layout";
import { COMPARATIVO_URL } from "@/lib/links";
import { Wrap } from "./Section";

// Measured numbers from the README; the field draws exactly this many dots.
const TERMINAL = 61_500;
const FACET = 1_900;
const PITCH = 3; // canvas pixels per dot: two lit, one of gap
// The first time it explains; asked for, it answers.
const SHOW = 1500;
const ANSWER = 700;
// Claude's own aurora, left to right.
const INKS = [
  [217, 119, 87],
  [232, 160, 127],
  [232, 230, 220],
];
const noise = (i: number) => {
  const x = Math.sin(i * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

function lay(cols: number, rows: number) {
  const ink = new Uint32Array(TERMINAL);
  const turn = new Float32Array(TERMINAL);
  for (let i = 0; i < TERMINAL; i++) {
    const u = ((i % cols) / cols) * 1.999;
    const v = Math.floor(i / cols) / rows;
    const k = Math.floor(u);
    const light = 0.58 + 0.3 * Math.sin(u * 3 + v * 5 + Math.sin(u * 7) * 0.8) ** 2 + 0.12 * noise(i + 7);
    const [r, g, b] = INKS[k].map((a, n) => Math.round((a + (INKS[k + 1][n] - a) * (u - k)) * light));
    ink[i] = 0xff000000 | (b << 16) | (g << 8) | r;
    // The end goes first, each dot a little out of step; the first 1,900 are the ones Facet keeps.
    turn[i] = i < FACET ? 9 : (1 - i / TERMINAL) * 0.9 + noise(i) * 0.4;
  }
  return { cols, ink, turn };
}

/** 61,500 dots, one per token. Switched to Facet, all but 1,900 go, and what they were covering can be read. */
export function Dots() {
  const c = t.components.dots;
  const tag = getLocale() === "pt" ? "pt-BR" : "en-US";
  const num = (n: number) => `~${n.toLocaleString(tag)}`;
  const usd = (n: number) => n.toLocaleString(tag, { style: "currency", currency: "USD" });
  const reduced = useReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true, amount: 0.3 });
  const [facet, setFacet] = useState(false);
  const gone = useRef(0);
  const auto = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [turn, setTurn] = useState(SHOW);
  const field = useRef<ReturnType<typeof lay> | null>(null);

  const draw = useCallback(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    const width = box.current?.clientWidth ?? 0;
    if (!el || !ctx || !width) return;
    const css = width < 640 ? 1.5 : 3; // a phone gets smaller dots, never fewer
    const cols = Math.floor(width / css);
    const rows = Math.ceil(TERMINAL / cols);
    if (el.width !== cols * PITCH || el.height !== rows * PITCH) {
      el.width = cols * PITCH;
      el.height = rows * PITCH;
      el.style.width = `${cols * css}px`;
      el.style.height = `${rows * css}px`;
    }
    // Colour and turn of each dot only change with the size; worked out on every frame they made it stutter.
    if (field.current?.cols !== cols) field.current = lay(cols, rows);
    const { ink, turn } = field.current;
    const img = ctx.createImageData(el.width, el.height);
    const px = new Uint32Array(img.data.buffer);
    for (let i = 0; i < TERMINAL; i++) {
      if (gone.current * 1.3 > turn[i]) continue;
      const at = Math.floor(i / cols) * PITCH * el.width + (i % cols) * PITCH;
      px[at] = px[at + 1] = px[at + el.width] = px[at + el.width + 1] = ink[i];
    }
    ctx.putImageData(img, 0, 0);
  }, []);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(draw);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [draw]);
  // Shown whole for a moment, then it goes by itself once; after that it is the visitor's switch.
  useEffect(() => {
    if (!seen) return;
    auto.current = setTimeout(() => setFacet(true), 1400);
    return () => clearTimeout(auto.current);
  }, [seen]);
  useEffect(() => {
    const to = facet ? 1 : 0;
    const from = gone.current;
    if (from === to) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = reduced ? 1 : Math.min(1, Math.max(0, (now - start) / turn));
      gone.current = from + (to - from) * p;
      draw();
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [facet, reduced, draw, turn]);

  return (
    <section data-agent="claude" className={GAP}>
      <Wrap>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div>
            <h2 className={TITLE}>{c.title}</h2>
            <p className="mt-4 text-muted">{c.body}</p>
          </div>
          <fieldset className="dots-switch" data-facet={facet || undefined}>
            <legend className="sr-only">{c.body}</legend>
            {[false, true].map((x) => (
              <button
                key={String(x)}
                type="button"
                aria-pressed={facet === x}
                className="press"
                onClick={() => {
                  clearTimeout(auto.current);
                  setTurn(ANSWER);
                  setFacet(x);
                }}
              >
                {x ? "Facet" : c.terminal}
                <b>{num(x ? FACET : TERMINAL)}</b>
              </button>
            ))}
          </fieldset>
        </div>
        <div ref={box} className="relative mt-10">
          <div aria-hidden="true" className="pointer-events-none relative z-[1]">
            <canvas ref={canvas} className="block [image-rendering:pixelated]" />
          </div>
          <div
            className="dots-under"
            data-shown={facet || undefined}
            style={{ "--wait": `${turn * 0.6}ms` } as CSSProperties}
          >
            <p className="text-balance text-[1.375rem] leading-[1.35] tracking-[-0.02em] sm:text-4xl sm:leading-[1.3]">
              {c.code({ a: usd(0.08), b: usd(0.2), c: usd(0.74), d: usd(1.28) })}
            </p>
            <p className="mt-5 max-w-[60ch] text-pretty text-sm text-muted sm:text-base">{c.codeNote}</p>
          </div>
        </div>
        <p className="mt-4 text-sm text-muted">
          {c.note}{" "}
          <a href={COMPARATIVO_URL} className="inline-block py-1 underline underline-offset-4 hover:text-fg">
            {c.method}
          </a>
        </p>
      </Wrap>
    </section>
  );
}
