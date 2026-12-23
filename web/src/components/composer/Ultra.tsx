// Ultracode picked: its bars come alive (lib/ultra.ts), only there and only with the menu open.
import { useEffect, useRef, useState } from "react";
import { reduceMotion } from "../../lib/format";
import { CELL } from "../../lib/sky";
import { newSpectrum, paintSpectrum } from "../../lib/ultra";

/** The spectrum over the effort control, from its foot. `burst` counts the times the level was reached. */
export function UltraSpectrum({ on, burst }: { on: boolean; burst: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ on, hit: Number.NEGATIVE_INFINITY });
  live.current.on = on;
  useEffect(() => {
    if (burst) live.current.hit = performance.now();
  }, [burst]);
  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!on || !canvas || !box || !ctx || reduceMotion()) return;
    const w = Math.ceil(box.clientWidth / CELL);
    const h = Math.ceil(box.clientHeight / CELL);
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w * CELL}px`;
    canvas.style.height = `${h * CELL}px`;
    const s = newSpectrum(w);
    let raf = 0;
    const step = (now: number) => {
      const since = (now - live.current.hit) / 1000;
      // Up at once, down in half a second: an answer to the click, not a show.
      const kick = since < 0 || since > 1 ? 0 : Math.exp(-since * 5);
      ctx.putImageData(new ImageData(paintSpectrum(s, w, h, now / 1000, 8, kick), w, h), 0, 0);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, w, h);
    };
  }, [on]);
  return <canvas className="ultra-spectrum" ref={ref} />;
}

const NOISE = "█▓▒░#%&$@01<>/\\";
/** The level's name, decoded letter by letter when it is reached. */
export function Decoded({ text, burst }: { text: string; burst: number }) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    setShown(text);
    if (!burst || reduceMotion()) return;
    let n = 0;
    const id = setInterval(() => {
      n++;
      const solid = n - 1;
      setShown([...text].map((c, i) => (i < solid ? c : NOISE[Math.floor(Math.random() * NOISE.length)])).join(""));
      if (solid >= text.length) clearInterval(id);
    }, 34);
    return () => clearInterval(id);
  }, [text, burst]);
  return <span aria-hidden="true">{shown}</span>;
}
