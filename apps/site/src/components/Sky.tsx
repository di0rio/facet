"use client";

import { CELL, dissolve, paintSky, type Rgb } from "@app/lib/sky";
import { useEffect, useRef } from "react";
import { AGENTS, type Agent } from "@/lib/agents";

const TURN = 620; // as in the app
const inksOf = (list: string) =>
  (list.match(/[\da-f]{6}/gi) ?? []).map(
    (hex) => [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb,
  );

/** The app's aurora (web/src/components/home/Sky.tsx). "all" runs through the six companies' colours. */
export function Sky({ look, className = "" }: { look: Agent | "all"; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const shown = useRef<{ px: Uint8ClampedArray<ArrayBuffer>; w: number; look: string } | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !box || !ctx) return;
    let raf = 0;
    const draw = () => {
      cancelAnimationFrame(raf);
      const w = Math.ceil(box.clientWidth / CELL);
      const h = Math.ceil(box.clientHeight / CELL);
      if (!w || !h) return;
      const px = paintSky(
        w,
        h,
        look === "all" ? 4.4 : AGENTS.indexOf(look) * 1.7 + 0.6,
        inksOf(getComputedStyle(canvas).getPropertyValue("--sky")),
      );
      const old = shown.current;
      const put = (data: Uint8ClampedArray<ArrayBuffer>) => {
        shown.current = { px: data, w, look };
        ctx.putImageData(new ImageData(data, w, h), 0, 0);
      };
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${w * CELL}px`;
        canvas.style.height = `${h * CELL}px`;
      }
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!old || old.look === look || old.w !== w || old.px.length !== px.length || still) return put(px);
      const start = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, Math.max(0, (now - start) / TURN));
        put(k < 1 ? dissolve(old.px, px, w, k) : px);
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [look]);
  return (
    <div data-agent={look} aria-hidden="true" className={`pointer-events-none overflow-hidden ${className}`}>
      <canvas ref={ref} className="[image-rendering:pixelated]" />
    </div>
  );
}
