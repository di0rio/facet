// The aurora over a new chat, and the strip of it that stays over the conversation (lib/sky.ts). Drawn once and left alone: it only moves when another
// agent is picked, and then its pixels turn into the new agent's.
import { useEffect, useRef } from "react";
import { AGENTS, type Agent } from "../../lib/agents";
import { reduceMotion } from "../../lib/format";
import { CELL, dissolve, paintSky, type Rgb } from "../../lib/sky";

const TURN = 620;

const inksOf = (list: string) =>
  (list.match(/[\da-f]{6}/gi) ?? []).map(
    (hex) => [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb,
  );

export function Sky({ look, strip }: { look: string; strip: boolean }) {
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
      // The colours stay in tokens.css, with the others.
      const inks = inksOf(getComputedStyle(canvas).getPropertyValue("--sky"));
      if (!inks.length) return;
      const px = paintSky(w, h, AGENTS.indexOf(look as Agent) * 1.7 + 0.6, inks, strip);
      const old = shown.current;
      // What is really on screen: another agent picked halfway starts from there.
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
      if (!old || old.look === look || old.w !== w || old.px.length !== px.length || reduceMotion()) return put(px);
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - start) / TURN));
        put(t < 1 ? dissolve(old.px, px, w, t) : px);
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    const ro = new ResizeObserver(draw); // it also reports the first size
    ro.observe(box);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [look, strip]);
  return (
    <div className="sky" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
