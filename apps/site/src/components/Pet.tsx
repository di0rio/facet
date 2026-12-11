"use client";

import { createMascot, type Mascot } from "@app/lib/mascot";
import { useEffect, useRef } from "react";
import type { Agent } from "@/lib/agents";

/** One of the app's pixel pets; swaps with its pop animation when `agent` changes. */
export function Pet({
  agent,
  className,
  cheer = 0,
  px = 3,
}: {
  agent: Agent;
  className?: string;
  cheer?: number;
  px?: number;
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
    return () => {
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
  return <div ref={host} className={className} aria-hidden="true" />;
}
