"use client";

import { Pause, Play } from "lucide-react";
import { useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";

/** A recording of the app: plays while on screen, and stays paused once the visitor pauses it. */
export function Clip({ name, label, width, height }: { name: string; label: string; width: number; height: number }) {
  const c = t.components.clip;
  const ref = useRef<HTMLVideoElement>(null);
  const seen = useInView(ref, { amount: 0.3 });
  const reduced = useReducedMotion();
  const held = useRef(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (!seen) v.pause();
    else if (!reduced && !held.current) v.play().catch(() => {});
  }, [seen, reduced]);
  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    held.current = !v.paused;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  return (
    <figure>
      <div className="clip overflow-hidden rounded-xl border border-line">
        <video
          ref={ref}
          src={`/${name}.mp4`}
          poster={`/${name}.webp`}
          width={width}
          height={height}
          muted
          loop
          playsInline
          preload="none"
          aria-label={label}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className="block h-auto w-full"
        />
      </div>
      <figcaption className="mt-3 flex items-center gap-3 text-sm text-muted">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? c.pause : c.play}
          className="press grid size-9 place-items-center rounded-full bg-fill pointer-coarse:size-11"
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        {c.real}
      </figcaption>
    </figure>
  );
}
