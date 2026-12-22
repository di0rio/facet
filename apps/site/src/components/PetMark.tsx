"use client";

import { motion, useAnimate, useInView, useReducedMotion, useScroll, useTransform } from "motion/react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { Agent } from "@/lib/agents";
import { PET_H, PET_W, Pet, Scaled } from "./Pet";

const WORD = ["F", "a", "c", "e", "t"] as const;
type Geo = {
  s: number;
  f: { left: number; right: number; top: number };
  t: { left: number; right: number; top: number };
  ace: { left: number; right: number; top: number };
};

/**
 * The page's last word: a huge "Facet" rising out of the end of the page, with the six pets living
 * on it. One sits on the F's bar, one on the t, and four stroll along the tops of "ace", turning,
 * pausing and hopping now and then. Letter edges are measured from the rendered font, so the pets
 * stand on the glyphs at any width.
 */
export function PetMark() {
  const reduced = useReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  // Measured against the rising layer itself, so the scroll offset it carries cancels out.
  const layer = useRef<HTMLDivElement>(null);
  const word = useRef<HTMLParagraphElement>(null);
  const base = useRef<HTMLSpanElement>(null);
  const letters = useRef<(HTMLSpanElement | null)[]>([]);
  const [geo, setGeo] = useState<Geo | null>(null);
  const { scrollYProgress } = useScroll({ target: wrap, offset: ["start end", "end end"] });
  const y = useTransform(scrollYProgress, [0, 1], ["35%", "0%"]);
  // The pets fly in on jetpacks the first time the wordmark comes into view.
  const go = useInView(wrap, { once: true, amount: 0.35 });

  useEffect(() => {
    const el = layer.current;
    const p = word.current;
    if (!el || !p) return;
    const ctx = document.createElement("canvas").getContext("2d");
    const measure = () => {
      if (!ctx || !base.current) return;
      const box = el.getBoundingClientRect();
      const cs = getComputedStyle(p);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const ascent = (s: string) => ctx.measureText(s).actualBoundingBoxAscent;
      const baseline = base.current.getBoundingClientRect().top - box.top;
      const rect = (i: number) => {
        const r = letters.current[i]?.getBoundingClientRect();
        return r ? { left: r.left - box.left, right: r.right - box.left } : { left: 0, right: 0 };
      };
      const size = Number.parseFloat(cs.fontSize);
      setGeo({
        s: Math.min(1.15, Math.max(0.42, size / 340)),
        f: { ...rect(0), top: baseline - ascent("F") },
        t: { ...rect(4), top: baseline - ascent("t") },
        ace: { left: rect(1).left, right: rect(3).right, top: baseline - ascent("x") },
      });
    };
    let alive = true;
    document.fonts.ready.then(() => alive && measure());
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, []);

  const w = geo ? PET_W * geo.s : 0;
  return (
    <div
      ref={wrap}
      aria-hidden="true"
      className="pointer-events-none relative mt-4 overflow-hidden pt-24 select-none sm:mt-16"
    >
      {/* Stopped in CSS: the server can't know the preference, and a style that differs breaks hydration. */}
      <motion.div ref={layer} style={{ y }} className="relative motion-reduce:transform-none!">
        <p
          ref={word}
          className="bigmark text-center font-semibold text-[clamp(110px,25vw,400px)] leading-[0.78] tracking-[-0.04em]"
        >
          <span ref={base} className="inline-block h-0 w-0" />
          {WORD.map((ch, i) => (
            <span
              key={ch}
              ref={(n) => {
                letters.current[i] = n;
              }}
            >
              {ch}
            </span>
          ))}
        </p>
        {geo && go && (
          <>
            <Sitter
              agent="claude"
              s={geo.s}
              x={geo.f.left + (geo.f.right - geo.f.left - w) * 0.55}
              top={geo.f.top}
              order={0}
              bounds={wrap}
            />
            <Sitter
              agent="codex"
              s={geo.s}
              x={(geo.t.left + geo.t.right - w) / 2}
              top={geo.t.top}
              beat={2900}
              order={5}
              bounds={wrap}
            />
            {(["gemini", "grok", "cursor", "opencode"] as const).map((a, i) => (
              <Walker
                key={a}
                agent={a}
                s={geo.s}
                min={geo.ace.left}
                max={geo.ace.right - w}
                top={geo.ace.top}
                start={(i + 0.5) / 4}
                order={i + 1}
                reduced={!!reduced}
                bounds={wrap}
              />
            ))}
          </>
        )}
      </motion.div>
    </div>
  );
}

/** A pet that stays put on one letter and hops on its own beat. */
function Sitter({
  agent,
  s,
  x,
  top,
  order,
  beat = 3700,
  bounds,
}: {
  agent: Agent;
  s: number;
  x: number;
  top: number;
  order: number;
  beat?: number;
  bounds: RefObject<HTMLDivElement | null>;
}) {
  const [cheer, setCheer] = useState(0);
  const reduced = useReducedMotion();
  const seen = useInView(bounds);
  useEffect(() => {
    if (reduced || !seen) return;
    const id = setInterval(() => setCheer((c) => c + 1), beat);
    return () => clearInterval(id);
  }, [beat, reduced, seen]);
  return (
    // The mark ignores the pointer; the pets take it back so they can be picked up.
    <div
      className="pointer-events-auto absolute left-0"
      style={{ top: top - PET_H * s, transform: `translateX(${x}px)` }}
    >
      <Arrive order={order} s={s}>
        <Grab bounds={bounds} onDrop={() => setCheer((c) => c + 1)}>
          <Scaled s={s}>
            <Pet agent={agent} cheer={cheer} />
          </Scaled>
        </Grab>
      </Arrive>
    </div>
  );
}

/** A pet that strolls back and forth along a stretch of letter tops, turning to face where it goes. */
function Walker({
  agent,
  s,
  min,
  max,
  top,
  start,
  order,
  reduced,
  bounds,
}: {
  agent: Agent;
  s: number;
  min: number;
  max: number;
  top: number;
  start: number;
  order: number;
  reduced: boolean;
  bounds: RefObject<HTMLDivElement | null>;
}) {
  const [scope, animate] = useAnimate();
  const [cheer, setCheer] = useState(0);
  // Picked up mid-stroll, the walk pauses where it is and resumes from there when let go.
  const held = useRef(false);
  const live = useRef<{ pause(): void; play(): void }[]>([]);
  // Out of sight it stops where it is, so the page costs nothing while the visitor is further up.
  const seen = useInView(bounds);
  const away = useRef(false);
  useEffect(() => {
    away.current = !seen;
    for (const a of live.current) {
      if (!seen) a.pause();
      else if (!held.current) a.play();
    }
  }, [seen]);

  useEffect(() => {
    const span = Math.max(0, max - min);
    let x = min + span * start;
    animate(scope.current, { x }, { duration: 0 });
    if (reduced || !span) return;
    let alive = true;
    const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      // Not before it has landed (Arrive's flight), then each on its own beat.
      await rest(FLIGHT + order * STAGGER + 300 + start * 1800);
      while (alive) {
        while ((held.current || away.current) && alive) await rest(150);
        const to = min + Math.random() * span;
        const dist = Math.abs(to - x);
        if (dist > 12) {
          animate("[data-face]", { scaleX: to > x ? 1 : -1 }, { duration: 0.15 });
          const duration = dist / (38 * s);
          const steps = Math.max(1, Math.round(duration / 0.28));
          const step = animate(
            "[data-step]",
            { y: [0, -3 * s, 0] },
            { duration: 0.28, repeat: steps - 1, ease: "easeOut" },
          );
          const move = animate(scope.current, { x: to }, { duration, ease: "linear" });
          live.current = [step, move];
          await move;
          // A finished step would start over if told to play again.
          live.current = [];
          x = to;
        }
        if (!alive) break;
        if (Math.random() < 0.45) setCheer((c) => c + 1);
        await rest(700 + Math.random() * 2600);
      }
    })();
    return () => {
      alive = false;
    };
  }, [animate, scope, min, max, start, order, s, reduced]);

  return (
    <div ref={scope} className="pointer-events-auto absolute left-0" style={{ top: top - PET_H * s }}>
      <Arrive order={order} s={s}>
        <Grab
          bounds={bounds}
          onHold={() => {
            held.current = true;
            for (const a of live.current) a.pause();
          }}
          onDrop={() => {
            held.current = false;
            for (const a of live.current) a.play();
            setCheer((c) => c + 1);
          }}
        >
          <div data-face>
            <div data-step>
              <Scaled s={s}>
                <Pet agent={agent} cheer={cheer} />
              </Scaled>
            </div>
          </div>
        </Grab>
      </Arrive>
    </div>
  );
}

/**
 * Lets a pet be picked up and thrown inside the mark; it springs back onto its letter and hops.
 * The app's own drag lives on the canvas and moves it in the canvas's space, which here is scaled
 * and, for walkers, mirrored, so the pet slid off the cursor and snapped to the wrong spot. It is
 * switched off, and the pet is dragged from out here, in screen space.
 */
function Grab({
  bounds,
  onHold,
  onDrop,
  children,
}: {
  bounds: RefObject<HTMLDivElement | null>;
  onHold?: () => void;
  onDrop: () => void;
  children: ReactNode;
}) {
  return (
    <motion.div
      drag
      dragConstraints={bounds}
      dragElastic={0.12}
      dragSnapToOrigin
      dragTransition={{ bounceStiffness: 240, bounceDamping: 14 }}
      whileDrag={{ scale: 1.08, rotate: -5 }}
      onDragStart={onHold}
      onDragEnd={onDrop}
      className="cursor-grab touch-none active:cursor-grabbing [&_canvas]:pointer-events-none"
    >
      {children}
    </motion.div>
  );
}

// A flight's length and the gap between take-offs, in ms (the spring below settles in about this).
const FLIGHT = 1700;
const STAGGER = 160;

/**
 * Drops a pet in from above on a jetpack: flights start from different heights and tilts so they
 * don't land as one block. The flames go out on landing and the tanks fade a moment later.
 */
function Arrive({ order, s, children }: { order: number; s: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<"fly" | "landed" | "gone">(reduced ? "gone" : "fly");
  useEffect(() => {
    if (phase !== "landed") return;
    const id = setTimeout(() => setPhase("gone"), 900);
    return () => clearTimeout(id);
  }, [phase]);
  return (
    <motion.div
      initial={
        reduced ? false : { y: -420 - (order % 3) * 90, x: (order - 2.5) * 30, rotate: (order % 2 ? 1 : -1) * 14 }
      }
      animate={{ y: 0, x: 0, rotate: 0 }}
      transition={{ type: "spring", stiffness: 90, damping: 12, mass: 1.1, delay: 0.15 + (order * STAGGER) / 1000 }}
      onAnimationComplete={() => setPhase((p) => (p === "fly" ? "landed" : p))}
      className="relative origin-bottom"
    >
      {phase !== "gone" && <Jetpack lit={phase === "fly"} s={s} />}
      {children}
    </motion.div>
  );
}

/** Two pixel tanks behind the pet and their flames, on the pet's own 26-column grid. */
function Jetpack({ lit, s }: { lit: boolean; s: number }) {
  return (
    <svg
      viewBox="0 0 26 28"
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0"
      style={{ width: PET_W * s, height: 84 * s }}
      shapeRendering="crispEdges"
    >
      <g fill="#6b6f78">
        <rect x="2" y="10" width="3" height="8" />
        <rect x="21" y="10" width="3" height="8" />
      </g>
      <g fill="#b4b9c2">
        <rect x="2" y="10" width="1" height="8" />
        <rect x="21" y="10" width="1" height="8" />
        <rect x="2" y="9" width="3" height="1" />
        <rect x="21" y="9" width="3" height="1" />
      </g>
      <g className={`flame transition-opacity duration-300 ${lit ? "opacity-100" : "opacity-0"}`}>
        <rect x="2" y="18" width="3" height="2" fill="#ffd36b" />
        <rect x="21" y="18" width="3" height="2" fill="#ffd36b" />
        <rect x="2.5" y="20" width="2" height="3" fill="#ff8a3d" />
        <rect x="21.5" y="20" width="2" height="3" fill="#ff8a3d" />
        <rect x="3" y="23" width="1" height="2" fill="#e5484d" />
        <rect x="22" y="23" width="1" height="2" fill="#e5484d" />
      </g>
    </svg>
  );
}
