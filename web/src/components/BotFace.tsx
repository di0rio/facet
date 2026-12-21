// A bot's pet standing still, one canvas pixel per sprite cell: the sidebar's rows and the picker.
import { useEffect, useRef } from "react";
import { BOT_SPRITES, type BotPet } from "../lib/botPets";

export function BotFace({ pet, className }: { pet: BotPet; className?: string }) {
  const box = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = box.current?.getContext("2d");
    if (!ctx) return;
    const s = BOT_SPRITES[pet];
    ctx.clearRect(0, 0, 16, 16);
    const dot = (x: number, y: number, c: string) => {
      if (c === ".") return;
      ctx.fillStyle = s.pal[c];
      ctx.fillRect(x, y, 1, 1);
    };
    [...s.body, s.legs[0]].forEach((row, y) => {
      [...row].forEach((c, x) => {
        dot(x, y, c);
      });
    });
    for (const [x, y] of s.eyes) {
      dot(x, y, s.eye);
      dot(x, y + 1, s.eye);
    }
  }, [pet]);
  // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas takes no focus
  return <canvas ref={box} width={16} height={16} className={`bot-face ${className ?? ""}`} aria-hidden="true" />;
}
