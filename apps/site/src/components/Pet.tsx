"use client";

import { createMascot, type Mascot } from "@app/lib/mascot";
import { type ReactNode, useEffect, useRef } from "react";
import type { Agent } from "@/lib/agents";

// The pet canvas: 26 by 22 cells at px 3.
export const PET_W = 78;
export const PET_H = 66;

/** Pets draw at a fixed pixel size; this scales one by `s` and keeps its layout box in step. */
export function Scaled({ s, children }: { s: number; children: ReactNode }) {
  return (
    <div style={{ width: PET_W * s, height: PET_H * s }}>
      <div className="origin-top-left" style={{ width: PET_W, height: PET_H, transform: `scale(${s})` }}>
        {children}
      </div>
    </div>
  );
}

/** One of the app's pixel pets; swaps with its pop animation when `agent` changes. */
export function Pet({
  agent,
  className,
  cheer = 0,
  px = 3,
  mode,
}: {
  agent: Agent;
  className?: string;
  cheer?: number;
  px?: number;
  /** What the pet is doing, as in the app during a turn; left out, it just idles. */
  mode?: "idle" | "reading" | "working";
}) {
  const host = useRef<HTMLDivElement>(null);
  const pet = useRef<Mascot | null>(null);
  // px is fixed per tile, so the mount effect reads it once instead of depending on it.
  const pxRef = useRef(px);
  useEffect(() => {
    if (!host.current) return;
    const m = createMascot({ px: pxRef.current });
    m.mount(host.current);
    pet.current = m;
    const watch = new IntersectionObserver(([e]) => m.setVisible(e.isIntersecting), { rootMargin: "100px" });
    watch.observe(host.current);
    return () => {
      watch.disconnect();
      m.destroy();
      pet.current = null;
    };
  }, []);
  useEffect(() => {
    pet.current?.setAgent(agent);
  }, [agent]);
  // Each bump of `cheer` plays the pet's happy hop (the one it does when a reply lands in the app).
  useEffect(() => {
    if (cheer) pet.current?.happy();
  }, [cheer]);
  useEffect(() => {
    const p = pet.current;
    if (!p || !mode) return;
    if (mode === "idle") {
      p.setWorking(false);
      p.setReading(false);
      return;
    }
    p.setReading(true);
    if (mode === "working") p.setWorking(true);
  }, [mode]);
  return <div ref={host} className={className} aria-hidden="true" />;
}
