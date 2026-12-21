// A bot's profile picture whose facets come apart into 2.5D (lib/portrait.ts) when the pointer or
// the keyboard is on its row, or while the bot runs. It looks at the pointer, turns around on a
// click and when a run ends. Nothing moves otherwise: the clock only runs until the pose settles.
import { useEffect, useRef } from "react";
import { type BotShape, drawPortrait, type Pose, STILL } from "../../lib/portrait";

const TURN = Math.PI * 2;
const SPIN_MS = 760;
const HAPPY_MS = 1300;
/** Time to cover most of the way to a new pose. */
const EASE_MS = 90;
/** The canvas is this much wider than the picture: what lifts and turns needs the room. */
const ROOM = 1.5;

type Props = { shape: BotShape; busy: boolean; open: boolean };

export function BotPortrait({
  shape,
  busy = false,
  open = false,
  size = 44,
  within,
}: Partial<Props> & {
  shape: BotShape;
  /** In CSS pixels. */
  size?: number;
  /** The ancestor whose hover and focus open it. */
  within: string;
}) {
  const host = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<((p: Props) => void) | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: later props reach the running clock through `api`
  useEffect(() => {
    const el = canvas.current;
    const btn = host.current;
    const ctx = el?.getContext("2d");
    const area = btn?.closest<HTMLElement>(within);
    if (!el || !btn || !ctx || !area) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const want = { shape, busy, open, hover: false, focus: false, yaw: 0, pitch: 0 };
    const pose: Pose = { ...STILL, open: open || busy ? 1 : 0 };
    let shown = shape;
    let raf = 0;
    let last = 0;
    let base = 0; // where it looks, apart from a spin
    let spin: number | null = null;
    let happyUntil = 0;
    const timers = new Set<number>();
    const later = (f: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        f();
      }, ms);
      timers.add(id);
    };

    const isOpen = () => want.open || want.busy || want.hover || want.focus;
    const draw = () => {
      const box = Math.round(size * ROOM * (devicePixelRatio || 1));
      if (el.width !== box) el.width = el.height = box;
      drawPortrait(ctx, shown, pose, box, box / ROOM);
    };
    const step = (now: number) => {
      raf = 0;
      const dt = Math.min(48, last ? now - last : 16);
      last = now;
      const t = calm.matches ? 1 : 1 - Math.exp(-dt / EASE_MS);
      // Working, its facets rise in turn and it looks around; else it follows the pointer.
      const working = want.busy && !calm.matches;
      const yaw = working && !want.hover ? Math.sin(now / 700) * 0.4 : want.yaw;
      const goal = isOpen() || spin !== null ? 1 : 0;
      pose.wave = working ? now / 260 : null;
      pose.open += (goal - pose.open) * t;
      pose.pitch += (want.pitch - pose.pitch) * t;
      base += (yaw - base) * t;
      let turned = 0;
      if (spin !== null) {
        const p = Math.min(1, Math.max(0, now - spin) / SPIN_MS);
        const e = 1 - (1 - p) ** 3;
        turned = e * TURN;
        pose.hop = Math.sin(Math.PI * p) * 0.22;
        // A new shape takes its place while the back is what shows.
        if (e >= 0.5) shown = want.shape;
        if (p >= 1) {
          spin = null;
          turned = pose.hop = 0;
        }
      }
      pose.happy = now < happyUntil;
      const still =
        spin === null &&
        !working &&
        Math.abs(goal - pose.open) < 0.004 &&
        Math.abs(yaw - base) < 0.004 &&
        Math.abs(want.pitch - pose.pitch) < 0.004;
      if (still) {
        pose.open = goal;
        base = yaw;
        pose.pitch = want.pitch;
        last = 0;
      }
      pose.yaw = base + turned;
      draw();
      if (!still) raf = requestAnimationFrame(step);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(step);
    };
    const turn = () => {
      if (calm.matches) shown = want.shape;
      else spin ??= performance.now();
      kick();
    };
    const smile = () => {
      happyUntil = performance.now() + HAPPY_MS;
      later(kick, HAPPY_MS + 20);
      turn();
    };
    // Open, it blinks now and then; closed, it is a picture.
    const blink = () =>
      later(
        () => {
          if (isOpen() && !calm.matches && !document.hidden) {
            pose.eyes = 0;
            draw();
            later(() => {
              pose.eyes = 1;
              draw();
            }, 120);
          }
          blink();
        },
        2200 + Math.random() * 2600,
      );

    const move = (e: PointerEvent) => {
      const r = btn.getBoundingClientRect();
      const reach = Math.max(180, r.width * 2);
      const lim = (v: number) => Math.max(-1, Math.min(1, v));
      want.hover = true;
      want.yaw = lim((e.clientX - r.left - r.width / 2) / reach) * 0.7;
      want.pitch = lim((e.clientY - r.top - r.height / 2) / (reach / 2)) * -0.45;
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
    btn.addEventListener("click", smile);
    blink();
    draw();
    api.current = (p) => {
      const ended = want.busy && !p.busy;
      const other = p.shape !== want.shape;
      Object.assign(want, p);
      if (ended) smile();
      else if (other) turn();
      kick();
    };
    return () => {
      cancelAnimationFrame(raf);
      for (const id of timers) clearTimeout(id);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
      area.removeEventListener("focusin", focusIn);
      area.removeEventListener("focusout", focusOut);
      btn.removeEventListener("click", smile);
      api.current = null;
    };
  }, [size, within]);
  useEffect(() => api.current?.({ shape, busy, open }), [shape, busy, open]);

  const side = size * ROOM;
  return (
    // Only a toy: a keyboard or a screen reader misses nothing here.
    <button
      ref={host}
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      className="bot-portrait"
      style={{ width: size, height: size }}
    >
      <canvas ref={canvas} style={{ width: side, height: side }} />
    </button>
  );
}
