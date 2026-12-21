// A bot's face standing still: the sidebar's rows and the picker.
import { useEffect, useRef } from "react";
import { cx } from "../../lib/format";
import { type BotShape, drawPortrait, STILL } from "../../lib/portrait";

export function BotFace({ shape, size, className }: { shape: BotShape; size: number; className?: string }) {
  const box = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = box.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    el.width = el.height = Math.round(size * (devicePixelRatio || 1));
    drawPortrait(ctx, shape, STILL, el.width, el.width * 0.96);
  }, [shape, size]);
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no focus
    <canvas ref={box} className={cx("bot-face", className)} style={{ width: size, height: size }} aria-hidden="true" />
  );
}
