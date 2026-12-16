"use client";

import { Pause, Play } from "lucide-react";
import { motion, useInView, useReducedMotion, useScroll, useTransform } from "motion/react";
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { GAP } from "@/lib/layout";
import { Opening, Wrap } from "./Section";

// Where each part starts in public/handoff.mp4, in seconds; the last number is its length.
const CUTS = [0, 8.1, 12.4, 23.56];

/** The app itself, recorded: it grows to the width of the page as it scrolls in, and plays while on screen. */
export function Handoff() {
  const h = t.components.handoff;
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const seen = useInView(box, { amount: 0.4 });
  const [playing, setPlaying] = useState(false);
  // Once the visitor pauses, scrolling back doesn't start it again.
  const held = useRef(false);
  const { scrollYProgress } = useScroll({ target: box, offset: ["start end", "center center"] });
  // Tied straight to the scroll: a spring here would trail behind the hand.
  const transform = useTransform(
    scrollYProgress,
    (v) => `perspective(1800px) rotateX(${(1 - v) * 14}deg) scale(${0.82 + v * 0.18})`,
  );

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (!seen) v.pause();
    else if (!reduced && !held.current) v.play().catch(() => {});
  }, [seen, reduced]);

  const paint = useCallback(() => {
    const now = video.current?.currentTime ?? 0;
    bars.current.forEach((bar, i) => {
      const done = (now - CUTS[i]) / (CUTS[i + 1] - CUTS[i]);
      if (bar) bar.style.transform = `scaleX(${Math.min(1, Math.max(0, done))})`;
    });
  }, []);
  useEffect(() => {
    if (!playing) return;
    let id = requestAnimationFrame(function tick() {
      paint();
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [playing, paint]);

  // The bar follows the pointer from the press on, and the picture follows the bar. Playback picks up
  // from where it is let go, if it was playing.
  const resume = useRef(false);
  // A finger may only be scrolling past: it takes the bar once it moves sideways, or on a tap.
  const from = useRef<number | null>(null);
  const scrub = (e: PointerEvent<HTMLElement>) => {
    const v = video.current;
    if (!v) return;
    const spans = bars.current.map((b) => b?.parentElement?.getBoundingClientRect());
    const last = spans.length - 1;
    const at = spans.findIndex((r, i) => r && (e.clientX <= r.right || i === last));
    const r = spans[at];
    if (!r) return;
    const part = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    v.currentTime = Math.min(CUTS[last + 1] - 0.05, CUTS[at] + part * (CUTS[at + 1] - CUTS[at]));
    paint();
  };
  const track = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const v = video.current;
      if (!v || e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      resume.current = !v.paused;
      from.current = e.pointerType === "touch" ? e.clientX : null;
      if (from.current !== null) return;
      v.pause();
      scrub(e);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      if (from.current !== null) {
        if (Math.abs(e.clientX - from.current) < 8) return;
        from.current = null;
        video.current?.pause();
      }
      scrub(e);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (from.current !== null) scrub(e);
    },
    onLostPointerCapture: () => {
      if (resume.current) video.current?.play().catch(() => {});
    },
  };

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    held.current = !v.paused;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  return (
    <section className={`overflow-x-clip ${GAP}`}>
      <Wrap>
        <Opening title={h.title}>{h.body}</Opening>
        {/* As wide as the column, unless the screen is too short to show it whole. */}
        <div ref={box} className="mx-auto mt-10 w-[min(100%,132vh)] max-sm:w-full sm:mt-16">
          <motion.div
            style={{ transform }}
            className="overflow-hidden rounded-xl border border-line motion-reduce:transform-none!"
          >
            <video
              ref={video}
              src="/handoff.mp4"
              poster="/handoff.webp"
              width={1770}
              height={1140}
              muted
              loop
              playsInline
              preload="none"
              aria-label={`${h.one}. ${h.two}. ${h.three}.`}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              // Phones get the chat alone, cropped from the right: the whole window would be too small to read.
              className="block aspect-[1.14] h-auto w-full object-cover object-right sm:aspect-auto"
            />
          </motion.div>
          {/* The button is centred on the track; the labels and the note hang from the track's left edge. */}
          <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-4 sm:gap-x-6">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? h.pause : h.play}
              className="press grid size-10 shrink-0 place-items-center rounded-full bg-fill"
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <div {...track} aria-hidden="true" className="scrub grid grid-cols-3 gap-3 py-3 sm:gap-6">
              {CUTS.slice(1).map((end, i) => (
                <span key={end} className="scrub-bar block overflow-hidden rounded-full bg-fill">
                  <span
                    ref={(el) => {
                      bars.current[i] = el;
                    }}
                    style={{ transform: "scaleX(0)" }}
                    className="block h-full origin-left bg-fg"
                  />
                </span>
              ))}
            </div>
            <div className="col-start-2">
              <div className="grid grid-cols-3 gap-3 sm:gap-6">
                {[h.one, h.two, h.three].map((name, i) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      const v = video.current;
                      if (!v) return;
                      v.currentTime = CUTS[i] + 0.01;
                      held.current = false;
                      v.play().catch(() => {});
                    }}
                    className="press origin-top-left self-start py-1 pointer-coarse:py-3 text-left text-sm text-muted hover:text-fg sm:text-base"
                  >
                    {name}
                  </button>
                ))}
              </div>
              <p className="mt-4 text-sm text-muted">{h.note}</p>
            </div>
          </div>
        </div>
      </Wrap>
    </section>
  );
}
