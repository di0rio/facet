// A bot's face. At rest it is a flat picture; with the pointer near, or while the bot runs, its
// facets come apart into 2.5D (lib/portrait.ts) and it looks at the pointer. Springs drive it, so
// a click in the middle of a turn adds to it. The clock only runs until the pose settles.
import { useEffect, useLayoutEffect, useRef } from "react";
import { cx, reduceMotion } from "../../lib/format";
import { type BotShape, drawPortrait, type Pose, STILL } from "../../lib/portrait";
import { advance, arriveFrom, type Spring, settled } from "../../lib/spring";

const TURN = Math.PI * 2;
const HAPPY_MS = 1200;
/** The canvas is this much wider than the picture: what lifts and turns needs the room. */
const ROOM = 1.5;

type Live = { shape: BotShape; busy: boolean; open: boolean };

export function BotPortrait({
  shape,
  busy = false,
  open = false,
  size,
  within,
  label,
  onPress,
}: {
  shape: BotShape;
  busy?: boolean;
  /** Stays apart with no pointer near. */
  open?: boolean;
  /** In CSS pixels. */
  size: number;
  /** The ancestor in which it notices the pointer. */
  within: string;
  /** With `onPress` it is a control and needs a name; without, a toy that turns around. */
  label?: string;
  onPress?: () => void;
}) {
  const host = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<((p: Live) => void) | null>(null);

  // It comes from where it was in the view this one replaced, instead of appearing.
  useLayoutEffect(() => {
    const el = host.current;
    const from = arriveFrom();
    if (!el || !from || reduceMotion()) return;
    const to = el.getBoundingClientRect();
    if (!to.width) return;
    const dx = from.left + from.width / 2 - to.left - to.width / 2;
    const dy = from.top + from.height / 2 - to.top - to.height / 2;
    el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})` }, { transform: "none" }], {
      duration: 420,
      easing: "cubic-bezier(.32, .72, 0, 1)",
    });
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: later props reach the running clock through `api`
  useEffect(() => {
    const el = canvas.current;
    const btn = host.current;
    const ctx = el?.getContext("2d");
    const area = btn?.closest<HTMLElement>(within);
    if (!el || !btn || !ctx || !area) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const want = { shape, busy, open, near: false, yaw: 0, pitch: 0, turns: 0, press: 0 };
    const at: Record<"open" | "yaw" | "pitch" | "turn" | "press", Spring> = {
      open: { x: open || busy ? 1 : 0, v: 0 },
      yaw: { x: 0, v: 0 },
      pitch: { x: 0, v: 0 },
      turn: { x: 0, v: 0 },
      press: { x: 0, v: 0 },
    };
    const pose: Pose = { ...STILL, open: at.open.x };
    let shown = shape;
    let raf = 0;
    let last = 0;
    let happyUntil = 0;
    const timers = new Set<number>();
    const later = (f: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        f();
      }, ms);
      timers.add(id);
    };

    const isOpen = () => want.open || want.busy || want.near;
    const draw = () => {
      const box = Math.round(size * ROOM * (devicePixelRatio || 1));
      if (el.width !== box) el.width = el.height = box;
      drawPortrait(ctx, shown, pose, box, (box / ROOM) * (1 - 0.08 * at.press.x));
    };
    const step = (now: number) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const turning = !settled(at.turn, want.turns * TURN);
      const goals = {
        open: isOpen() || turning ? 1 : 0,
        yaw: want.yaw,
        pitch: want.pitch,
        turn: want.turns * TURN,
        press: want.press,
      };
      if (calm.matches) for (const k of Object.keys(goals) as (keyof typeof goals)[]) at[k] = { x: goals[k], v: 0 };
      else {
        advance(at.open, goals.open, dt, 0.35);
        advance(at.yaw, goals.yaw, dt, 0.35);
        advance(at.pitch, goals.pitch, dt, 0.35);
        advance(at.press, goals.press, dt, 0.2);
        // The one with a little overshoot: a click threw it.
        advance(at.turn, goals.turn, dt, 0.6, 0.82);
      }
      const working = want.busy && !calm.matches;
      const still =
        !working && Object.keys(goals).every((k) => settled(at[k as keyof typeof at], goals[k as keyof typeof goals]));
      if (still) {
        for (const k of Object.keys(goals) as (keyof typeof goals)[]) at[k] = { x: goals[k], v: 0 };
        last = 0;
      }
      pose.open = Math.max(0, at.open.x);
      pose.pitch = at.pitch.x;
      pose.yaw = at.yaw.x + at.turn.x;
      pose.hop = Math.abs(Math.sin(at.turn.x / 2)) * 0.16;
      pose.wave = working ? now / 260 : null; // the facets rise in turn while it works
      pose.happy = now < happyUntil;
      // A new shape takes its place while the back is what shows.
      if (still || calm.matches || Math.cos(pose.yaw) < 0) shown = want.shape;
      draw();
      if (!still) raf = requestAnimationFrame(step);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(step);
    };
    const turn = () => {
      want.turns++;
      kick();
    };
    // Near the pointer it blinks now and then; a picture does not.
    const blink = () =>
      later(
        () => {
          if (isOpen() && !calm.matches && !document.hidden) {
            pose.eyes = 0;
            draw();
            later(() => {
              pose.eyes = 1;
              draw();
            }, 110);
          }
          blink();
        },
        2400 + Math.random() * 2800,
      );

    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // a tap would leave it looking there
      const r = btn.getBoundingClientRect();
      const reach = Math.max(200, r.width * 2.5);
      const lim = (v: number) => Math.max(-1, Math.min(1, v));
      want.near = true;
      want.yaw = lim((e.clientX - r.left - r.width / 2) / reach) * 0.65;
      want.pitch = lim((e.clientY - r.top - r.height / 2) / reach) * -0.4;
      kick();
    };
    const leave = () => {
      want.near = false;
      want.yaw = want.pitch = 0;
      kick();
    };
    // It gives under the finger at once; the turn comes with the click.
    const press = (on: number) => () => {
      want.press = on;
      kick();
    };
    const down = press(1);
    const up = press(0);
    const click = () => {
      if (!onPress) turn();
    };
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", leave);
    btn.addEventListener("pointerdown", down);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    btn.addEventListener("click", click);
    blink();
    draw();
    api.current = (p) => {
      const ended = want.busy && !p.busy;
      const other = p.shape !== want.shape;
      Object.assign(want, p);
      if (ended) {
        happyUntil = performance.now() + HAPPY_MS;
        later(kick, HAPPY_MS + 20);
      }
      if (ended || other) turn();
      kick();
    };
    return () => {
      cancelAnimationFrame(raf);
      for (const id of timers) clearTimeout(id);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
      btn.removeEventListener("pointerdown", down);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      btn.removeEventListener("click", click);
      api.current = null;
    };
  }, [size, within, !onPress]);
  useEffect(() => api.current?.({ shape, busy, open }), [shape, busy, open]);

  const side = size * ROOM;
  return (
    <button
      ref={host}
      type="button"
      tabIndex={onPress ? undefined : -1}
      aria-hidden={onPress ? undefined : true}
      aria-label={label}
      data-tip={label}
      className={cx("bot-portrait", !onPress && "toy")}
      style={{ width: size, height: size }}
      onClick={onPress}
    >
      <canvas ref={canvas} style={{ width: side, height: side }} />
    </button>
  );
}
