// The ground under the board: a relief in dots, drawn once, so it costs nothing while it is there.
// Each team has its own, always the same.
import { useEffect, useRef } from "react";

const CELL = 4;

/** Slow hills from a few waves; the seed moves them, so no two teams share a relief. */
const height = (x: number, y: number, seed: number) =>
  Math.sin(x * 0.021 + seed) + Math.sin(y * 0.027 - seed * 1.7) + Math.sin((x + y) * 0.016 + seed * 2.3);

export function BoardField({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let seed = 0;
    for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) % 997;
    const draw = () => {
      const { width, height: h } = canvas.getBoundingClientRect();
      canvas.width = width;
      canvas.height = h;
      ctx.fillStyle = getComputedStyle(canvas).color;
      for (let j = 0; j * CELL < h; j++)
        for (let i = 0; i * CELL < width; i++) {
          const v = height(i, j, seed) * 1.1;
          // Over the slope, so a line is as wide on a plain as on a hillside.
          const slope = Math.hypot(height(i + 1, j, seed) * 1.1 - v, height(i, j + 1, seed) * 1.1 - v);
          const line = Math.abs(v - Math.round(v)) < Math.min(0.07, slope * 1.1);
          if (line) {
            ctx.globalAlpha = 0.035;
            ctx.fillRect(i * CELL, j * CELL, CELL, CELL);
          } else if (i % 4 === 0 && j % 4 === 0) {
            ctx.globalAlpha = 0.13;
            ctx.fillRect(i * CELL + 1, j * CELL + 1, 2, 2);
          }
        }
    };
    const ro = new ResizeObserver(draw); // it also reports the first size
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [id]);
  // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no focus
  return <canvas ref={ref} className="team-field" aria-hidden="true" />;
}
