"use client";

import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { AGENTS, type Agent } from "@/lib/agents";
import { Pet } from "./Pet";

/** The six pets fly in on jetpacks, land on the download card's top edge and dance: the page's closing celebration. */
export function Party() {
  const ref = useRef<HTMLDivElement>(null);
  const go = useInView(ref, { once: true, amount: 0.2 });
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="absolute inset-x-0 bottom-[calc(100%-2px)] flex origin-bottom scale-[.7] items-end justify-center gap-0 sm:scale-100 sm:gap-2"
    >
      {AGENTS.map((a, i) => (
        <Dancer key={a} agent={a} index={i} go={go} />
      ))}
    </div>
  );
}

type Phase = "wait" | "fly" | "dance";

function Dancer({ agent, index, go }: { agent: Agent; index: number; go: boolean }) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<Phase>("wait");
  const [cheer, setCheer] = useState(0);

  useEffect(() => {
    if (go) setPhase(reduced ? "dance" : "fly");
  }, [go, reduced]);

  // Dancing: a happy burst now and then, each pet on its own beat.
  useEffect(() => {
    if (phase !== "dance" || reduced) return;
    setCheer((c) => c + 1);
    const id = setInterval(() => setCheer((c) => c + 1), 2100 + index * 170);
    return () => clearInterval(id);
  }, [phase, reduced, index]);

  // Flights start from different heights and sides, so they don't arrive as one block.
  const from = { y: -260 - (index % 3) * 70, x: (index - 2.5) * 26, rotate: (index % 2 ? 1 : -1) * 14 };
  const animate =
    phase === "wait"
      ? { ...from, opacity: 0 }
      : phase === "fly"
        ? { y: 0, x: 0, rotate: 0, opacity: 1 }
        : reduced
          ? { y: 0, x: 0, rotate: 0, opacity: 1 }
          : { y: [0, -14, 0, -6, 0], rotate: [0, -6, 0, 6, 0], x: 0, opacity: 1 };
  const transition =
    phase === "fly"
      ? { type: "spring" as const, stiffness: 90, damping: 12, mass: 1.1, delay: 0.15 + index * 0.16 }
      : phase === "dance" && !reduced
        ? {
            duration: 0.9,
            repeat: Number.POSITIVE_INFINITY,
            repeatDelay: 0.35 + (index % 3) * 0.12,
            ease: "easeInOut" as const,
          }
        : { duration: 0 };

  return (
    <motion.div
      initial={{ ...from, opacity: 0 }}
      animate={animate}
      transition={transition}
      onAnimationComplete={() => phase === "fly" && setPhase("dance")}
      className="relative h-[66px] w-[78px] shrink-0 origin-bottom"
    >
      <Jetpack lit={phase === "fly"} />
      <Pet agent={agent} cheer={cheer} className="absolute inset-0" />
    </motion.div>
  );
}

/** Two pixel tanks behind the pet and their flames, which go out on landing. */
function Jetpack({ lit }: { lit: boolean }) {
  return (
    // Same 26-column grid as the pet canvas (3px cells), a few rows taller so flames hang below the tanks.
    <svg
      viewBox="0 0 26 28"
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-0 h-[84px] w-full [image-rendering:pixelated]"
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
