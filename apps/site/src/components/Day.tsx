"use client";

import { readSchedule } from "@app/lib/when";
import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import type { Agent } from "@/lib/agents";
import { isDay, paintDay } from "@/lib/daysky";
import { TITLE } from "@/lib/layout";
import { Pet } from "./Pet";
import { Wrap } from "./Section";

const CELL = 4;
const TURN = 1600;
const WHO: Agent[] = ["claude", "codex", "grok"];

/** A bot's sentence, read by the app's own code (web/src/lib/when.ts): the sky goes to the hour written in it. */
export function Day() {
  const c = t.components.day;
  const samples = [c.sample1, c.sample2, c.sample3];
  const reduced = useReducedMotion();
  const [text, setText] = useState<string>(samples[0]);
  const [agent, setAgent] = useState<Agent>("claude");
  const { slot } = readSchedule(text);
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef(9);
  const [there, setThere] = useState(true);
  // "Every hour" and a sentence with no time leave the sky where it is.
  const hour = slot && slot.every !== "hourly" ? slot.hour + (slot.minute ?? 0) / 60 : null;
  const [last, setLast] = useState(9);
  if (hour !== null && hour !== last) setLast(hour);

  useEffect(() => {
    const el = canvas.current;
    const box = el?.parentElement;
    const ctx = el?.getContext("2d");
    if (!el || !box || !ctx) return;
    let raf = 0;
    const draw = () => {
      const w = Math.ceil(box.clientWidth / CELL);
      const h = Math.ceil(box.clientHeight / CELL);
      if (!w || !h) return;
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      ctx.putImageData(new ImageData(paintDay(w, h, shown.current), w, h), 0, 0);
    };
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    const from = shown.current % 24;
    // Time only goes forward: 9 in the morning after 11 at night is the next day.
    const way = (last - from + 24) % 24;
    if (way) {
      setThere(false);
      const start = performance.now();
      const step = (now: number) => {
        const p = reduced ? 1 : Math.min(1, Math.max(0, (now - start) / TURN));
        shown.current = from + way * (p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2);
        draw();
        if (p < 1) raf = requestAnimationFrame(step);
        else setThere(true);
      };
      raf = requestAnimationFrame(step);
    }
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [last, reduced]);

  const time = slot ? `${String(slot.hour).padStart(2, "0")}:${String(slot.minute ?? 0).padStart(2, "0")}` : "";
  return (
    <section data-agent={agent} data-day={isDay(last) || undefined} className="day mt-28 sm:mt-44">
      <div aria-hidden="true" className="absolute inset-0">
        <canvas ref={canvas} className="size-full [image-rendering:pixelated]" />
      </div>
      <Wrap className="day-in relative flex flex-col">
        <h2 className={`${TITLE} day-ink pt-16 sm:pt-24`}>{c.title}</h2>
        <p className="day-ink mt-4 max-w-[46ch] text-pretty sm:text-lg">{c.body}</p>
        <div className="day-bottom">
          <ul className="mb-24 flex flex-wrap gap-2">
            {samples.map((x, i) => (
              <li key={x}>
                <button
                  type="button"
                  aria-pressed={text === x}
                  onClick={() => {
                    setText(x);
                    setAgent(WHO[i]);
                  }}
                  className="press day-sample"
                >
                  {x}
                </button>
              </li>
            ))}
          </ul>
          <div className="day-box">
            <Pet
              agent={agent}
              px={4}
              mode={slot && there ? "working" : "idle"}
              className="absolute right-6 bottom-full h-[88px] w-[104px]"
            />
            <label className="text-sm text-muted" htmlFor="bot">
              {c.label}
            </label>
            <input id="bot" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
            <p aria-live="polite" className={slot ? "font-medium text-primary" : "text-muted"}>
              {slot ? (slot.every === "hourly" ? c.hourly : c[slot.every]({ time })) : c.noTime}
            </p>
          </div>
          <p className="day-note">{c.note}</p>
        </div>
      </Wrap>
    </section>
  );
}
