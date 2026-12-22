// A bot's face. At rest it is a flat picture; with the pointer near, or while the bot runs, its
// facets come apart into 2.5D (lib/portrait.ts) and it looks at the pointer. Springs drive it, so
// a click in the middle of a turn adds to it. The clock only runs until the pose settles.
import { type MouseEvent, useEffect, useLayoutEffect, useRef } from "react";
import { reduceMotion } from "../../lib/format";
import { type BotShape, drawPortrait, type Pose, STILL } from "../../lib/portrait";
import { advance, arriveFrom, type Spring, settled } from "../../lib/spring";

const TURN = Math.PI * 2;
const HAPPY_MS = 1200;
/** The canvas is this much wider than the picture: what lifts and turns needs the room. */
const ROOM = 2;
const FLIGHT_MS = 620;
/** Its pieces drift this long after the pointer last moved, then rest: an open window left alone
 * must cost nothing. */
const DRIFT_MS = 9000;
/** Where a large one looks when nothing calls it: head on, the depth would not show. */
const REST = { yaw: 0.46, pitch: -0.24 };

type Live = { shape: BotShape; busy: boolean; open: boolean; asleep: boolean; nod: number };

export function BotPortrait({
  shape,
  busy = false,
  open = false,
  asleep = false,
  nod = 0,
  size,
  within,
  label,
  onPress,
  arrives = false,
}: {
  shape: BotShape;
  busy?: boolean;
  /** Stays apart with no pointer near. */
  open?: boolean;
  /** In pieces, eyes shut; it comes together when it wakes. */
  asleep?: boolean;
  /** It nods when this changes, and looks down at what is being written. */
  nod?: number;
  /** In CSS pixels. */
  size: number;
  /** The ancestor in which it notices the pointer. */
  within: string;
  /** What a press does. */
  label: string;
  onPress: (e: MouseEvent) => void;
  /** It takes the place of one that just left (`leaveFrom`). */
  arrives?: boolean;
}) {
  const host = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<((p: Live | null) => void) | null>(null);

  // It comes from where it was in the view this one replaced, turning around on its way.
  const flight = useRef(1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it appears
  useLayoutEffect(() => {
    const el = host.current;
    const from = arrives ? arriveFrom() : null;
    if (!el || !from || reduceMotion()) return;
    const to = el.getBoundingClientRect();
    if (!to.width) return;
    const dx = from.left + from.width / 2 - to.left - to.width / 2;
    const dy = from.top + from.height / 2 - to.top - to.height / 2;
    flight.current = from.width / to.width; // drawn as big as it starts, or it would be a blur
    const a = el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${flight.current})` }, { transform: "none" }],
      { duration: FLIGHT_MS, easing: "cubic-bezier(.32, .72, 0, 1)" },
    );
    a.onfinish = a.oncancel = () => {
      flight.current = 1;
      api.current?.(null);
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: later props reach the running clock through `api`
  useEffect(() => {
    const el = canvas.current;
    const btn = host.current;
    const ctx = el?.getContext("2d");
    const area = btn?.closest<HTMLElement>(within);
    if (!el || !btn || !ctx || !area) return;
    const rest = open ? REST : { yaw: 0, pitch: 0 };
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const want = { shape, busy, open, asleep, nod, near: false, yaw: rest.yaw, pitch: rest.pitch, turns: 0, press: 0 };
    const at: Record<"open" | "yaw" | "pitch" | "turn" | "press" | "apart", Spring> = {
      open: { x: open || busy ? 1 : 0, v: 0 },
      yaw: { x: rest.yaw, v: 0 },
      pitch: { x: rest.pitch, v: 0 },
      turn: { x: 0, v: 0 },
      press: { x: 0, v: 0 },
      apart: { x: asleep ? 1.25 : 0, v: 0 }, // it drifts in from a little further
    };
    if (flight.current > 1) want.turns = 1;
    const pose: Pose = { ...STILL, open: at.open.x, apart: at.apart.x, eyes: asleep ? 0 : 1 };
    let shown = shape;
    let raf = 0;
    let last = 0;
    let happyUntil = 0;
    let blinking = false;
    let driftUntil = performance.now() + DRIFT_MS;
    let odd = false;
    const timers = new Set<number>();
    const later = (f: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        f();
      }, ms);
      timers.add(id);
    };

    const isOpen = () => want.open || want.busy || want.near || want.asleep;
    const draw = () => {
      const box = Math.round(size * ROOM * (devicePixelRatio || 1) * flight.current);
      if (el.width !== box) el.width = el.height = box;
      drawPortrait(ctx, shown, pose, box, (box / ROOM) * (1 - 0.08 * at.press.x));
    };
    const step = (now: number) => {
      raf = 0;
      if (!btn.checkVisibility()) {
        last = 0;
        return; // the next change starts it again
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const turning = !settled(at.turn, want.turns * TURN);
      const goals = {
        open: isOpen() || turning ? 1 : 0,
        yaw: want.yaw + (want.busy && !want.near && !rest.yaw ? 0.35 : 0), // at work it shows its depth
        pitch: want.pitch,
        turn: want.turns * TURN,
        press: want.press,
        apart: want.asleep ? 1 : 0,
      };
      if (calm.matches) for (const k of Object.keys(goals) as (keyof typeof goals)[]) at[k] = { x: goals[k], v: 0 };
      else {
        advance(at.open, goals.open, dt, 0.35);
        advance(at.yaw, goals.yaw, dt, 0.35);
        advance(at.pitch, goals.pitch, dt, 0.35);
        advance(at.press, goals.press, dt, 0.2);
        // Pieces that fall into place arrive with speed: the only other one that overshoots.
        advance(at.apart, goals.apart, dt, want.asleep ? 0.9 : 0.5, want.asleep ? 1 : 0.62);
        // The one with a little overshoot: a click threw it.
        advance(at.turn, goals.turn, dt, 0.6, 0.82);
      }
      const drift = want.asleep ? Math.max(0, Math.min(1, (driftUntil - now) / 2500)) : 0;
      const working = (want.busy || drift > 0) && !calm.matches;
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
      pose.apart = at.apart.x;
      if (!calm.matches) pose.drift += dt * 1.1 * drift;
      if (!blinking) pose.eyes = Math.max(0, Math.min(1, 1 - at.apart.x * 1.6));
      pose.wave = want.busy && !calm.matches ? now / 260 : null; // the facets rise in turn while it works
      pose.happy = now < happyUntil;
      // A new shape takes its place while the back is what shows.
      if (still || calm.matches || Math.cos(pose.yaw) < 0) shown = want.shape;
      // The drift is slow: half the frames show it as well.
      odd = !odd;
      const moving = Math.abs(at.apart.v) + Math.abs(at.yaw.v) + Math.abs(at.turn.v) > 0.1;
      if (still || odd || moving || !want.asleep) draw();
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
          if (isOpen() && !want.asleep && !calm.matches && !document.hidden) {
            blinking = true;
            pose.eyes = 0;
            draw();
            later(() => {
              blinking = false;
              pose.eyes = Math.max(0, Math.min(1, 1 - at.apart.x * 1.6));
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
      driftUntil = performance.now() + DRIFT_MS;
      want.yaw = rest.yaw * 0.4 + lim((e.clientX - r.left - r.width / 2) / reach) * 0.65;
      want.pitch = lim((e.clientY - r.top - r.height / 2) / reach) * -0.4;
      kick();
    };
    const leave = () => {
      want.near = false;
      want.yaw = rest.yaw;
      want.pitch = rest.pitch;
      kick();
    };
    // It gives under the finger at once; the turn comes with the click.
    const press = (on: number) => () => {
      want.press = on;
      kick();
    };
    const down = press(1);
    const up = press(0);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", leave);
    btn.addEventListener("pointerdown", down);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    blink();
    draw();
    api.current = (p) => {
      if (p?.asleep) driftUntil = performance.now() + DRIFT_MS;
      if (!p) return draw(); // landed: back to its own size
      const woke = want.asleep && !p.asleep;
      const typed = p.nod !== want.nod;
      const ended = want.busy && !p.busy;
      const other = p.shape !== want.shape;
      Object.assign(want, p);
      if (typed && !want.near) {
        want.pitch = p.nod ? -0.4 : rest.pitch; // down, at the text
        at.press.v += 5;
      }
      if (ended || woke) {
        happyUntil = performance.now() + HAPPY_MS;
        later(kick, HAPPY_MS + 20);
      }
      if (ended || other || woke) turn();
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
      api.current = null;
    };
  }, [size, within]);
  useEffect(() => api.current?.({ shape, busy, open, asleep, nod }), [shape, busy, open, asleep, nod]);

  const side = size * ROOM;
  return (
    <button
      ref={host}
      type="button"
      aria-label={label}
      data-tip={label}
      className="bot-portrait"
      style={{ width: size, height: size }}
      onClick={onPress}
    >
      <canvas ref={canvas} style={{ width: side, height: side }} />
    </button>
  );
}
