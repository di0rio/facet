"use client";

import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import type { ReactNode } from "react";

// The pull is capped so a button never reaches its neighbour: buttons in a row sit 12px apart.
const MAX = 5;
const clamp = (v: number) => Math.max(-MAX, Math.min(MAX, v));

/** Leans a little toward the pointer while it hovers, and springs back when it leaves. */
export function Magnetic({ children, strength = 0.12 }: { children: ReactNode; strength?: number }) {
  const reduced = useReducedMotion();
  const x = useSpring(useMotionValue(0), { stiffness: 300, damping: 22, mass: 0.5 });
  const y = useSpring(useMotionValue(0), { stiffness: 300, damping: 22, mass: 0.5 });
  if (reduced) return <>{children}</>;
  return (
    <motion.span
      className="relative inline-flex hover:z-[1]"
      style={{ x, y }}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        // The box already moved by the current offset; measure from where it rests, or the pull feeds itself.
        const cx = r.left - x.get() + r.width / 2;
        const cy = r.top - y.get() + r.height / 2;
        x.set(clamp((e.clientX - cx) * strength));
        y.set(clamp((e.clientY - cy) * strength));
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.span>
  );
}
