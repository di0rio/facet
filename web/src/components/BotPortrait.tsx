// A bot's profile picture that turns into a 2.5D figure (lib/portrait.ts) when the pointer or the
// keyboard is on its row, or while the bot runs. It looks at the pointer, spins on a click and
// when a run ends. Nothing moves otherwise: the clock only runs until the pose settles.
import { useEffect, useRef } from "react";
import { BOT_SPRITES, type BotPet } from "../lib/botPets";
import { cx } from "../lib/format";
import { drawPortrait, type Pose } from "../lib/portrait";

const TURN = Math.PI * 2;
const SPIN_MS = 720;
/** Time to cover most of the way to a new pose. */
const EASE_MS = 90;
/** Room around the frame for what comes out of it, as a share of the frame. */
const ROOM = 0.5;

export function BotPortrait({
  pet,
  busy = false,
  open = false,
  size = 48,
  within,
}: {
  pet: BotPet;
  busy?: boolean;
  /** Stays a figure, with no pointer on it. */
  open?: boolean;
  /** Side of the frame, in CSS pixels. */
  size?: number;
  /** The ancestor whose hover and focus open it; its own frame when left out. */
  within?: string;
}) {
  const host = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<{ set(p: { pet?: BotPet; busy?: boolean; open?: boolean }): void } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the props below reach the running clock through `api`
  useEffect(() => {
    const el = canvas.current;
    const btn = host.current;
    const ctx = el?.getContext("2d");
    if (!el || !btn || !ctx) return;
    const area = (within ? btn.closest<HTMLElement>(within) : null) ?? btn;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const want = { pet, busy, open, hover: false, focus: false, yaw: 0, pitch: 0 };
    const pose: Pose = { open: open || busy ? 1 : 0, yaw: 0, pitch: 0, hop: 0, blink: false };
    let shown = pet;
    let raf = 0;
    let blinkTimer = 0;
    let last = 0;
    let base = 0; // where it looks, apart from a spin
    let spin: { from: number } | null = null;

    const isOpen = () => want.open || want.busy || want.hover || want.focus;
    const draw = () => {
      const k = devicePixelRatio || 1;
      const frame = Math.round(size * k);
      const box = Math.round(size * (1 + ROOM) * k);
      if (el.width !== box) el.width = el.height = box;
      drawPortrait(ctx, BOT_SPRITES[shown], pose, box, frame);
    };
    const step = (now: number) => {
      raf = 0;
      const dt = Math.min(48, last ? now - last : 16);
      last = now;
      const t = calm.matches ? 1 : 1 - Math.exp(-dt / EASE_MS);
      // Working, it looks from side to side; else it follows the pointer.
      const sway = want.busy && !want.hover && !calm.matches;
      const yaw = sway ? Math.sin(now / 620) * 0.5 : want.yaw;
      const goal = isOpen() ? 1 : 0;
      pose.open += (goal - pose.open) * t;
      pose.pitch += (want.pitch - pose.pitch) * t;
      let turned = 0;
      if (spin) {
        const p = Math.min(1, (now - spin.from) / SPIN_MS);
        const e = 1 - (1 - p) ** 3;
        turned = e * TURN;
        pose.hop = Math.sin(Math.PI * p) * 1.6;
        // Another pet takes its place while the back is what shows.
        if (e >= 0.5) shown = want.pet;
        if (p >= 1) {
          spin = null;
          turned = 0;
          pose.hop = 0;
        }
      }
      base += (yaw - base) * t;
      pose.yaw = base + turned;
      const still =
        !spin &&
        !sway &&
        Math.abs(goal - pose.open) < 0.004 &&
        Math.abs(yaw - base) < 0.004 &&
        Math.abs(want.pitch - pose.pitch) < 0.004;
      if (still) {
        pose.open = goal;
        pose.yaw = base = yaw;
        pose.pitch = want.pitch;
        last = 0;
      }
      draw();
      if (!still) raf = requestAnimationFrame(step);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(step);
    };
    const turn = () => {
      if (calm.matches) shown = want.pet;
      else if (!spin) spin = { from: performance.now() };
      kick();
    };
    // An open figure blinks now and then; a closed one is a picture.
    const blink = () => {
      blinkTimer = window.setTimeout(
        () => {
          if (isOpen() && !calm.matches && !document.hidden) {
            pose.blink = true;
            draw();
            setTimeout(() => {
              pose.blink = false;
              draw();
            }, 130);
          }
          blink();
        },
        2200 + Math.random() * 2600,
      );
    };

    const move = (e: PointerEvent) => {
      const r = btn.getBoundingClientRect();
      // Far away it looks as far as it can; close by, straight ahead.
      const reach = Math.max(160, r.width * 1.5);
      const lim = (v: number) => Math.max(-1, Math.min(1, v));
      want.hover = true;
      want.yaw = lim((e.clientX - r.left - r.width / 2) / reach) * 0.75;
      want.pitch = lim((e.clientY - r.top - r.height / 2) / (reach / 2)) * -0.3;
      kick();
    };
    const leave = () => {
      want.hover = false;
      want.yaw = want.pitch = 0;
      kick();
    };
    const focusIn = (e: FocusEvent) => {
      want.focus = e.target instanceof Element && e.target.matches(":focus-visible");
      kick();
    };
    const focusOut = () => {
      want.focus = false;
      kick();
    };
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", leave);
    area.addEventListener("focusin", focusIn);
    area.addEventListener("focusout", focusOut);
    btn.addEventListener("click", turn);
    blink();
    draw();
    api.current = {
      set(p) {
        const ended = want.busy && p.busy === false;
        const other = p.pet !== undefined && p.pet !== want.pet;
        Object.assign(want, p);
        if (other || ended) turn();
        kick();
      },
    };
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(blinkTimer);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
      area.removeEventListener("focusin", focusIn);
      area.removeEventListener("focusout", focusOut);
      btn.removeEventListener("click", turn);
      api.current = null;
    };
  }, [size, within]);
  useEffect(() => api.current?.set({ pet, busy, open }), [pet, busy, open]);

  return (
    // Only a toy: it does nothing a keyboard or a screen reader would miss.
    <button
      ref={host}
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      className={cx("bot-portrait", size > 48 && "big")}
      style={{ width: size, height: size }}
    >
      <canvas ref={canvas} style={{ width: size * (1 + ROOM), height: size * (1 + ROOM) }} />
    </button>
  );
}
