"use client";

import { createMascot } from "@app/lib/mascot";
import { useEffect, useRef } from "react";
import type { Agent } from "@/lib/agents";

/** One of the app's pixel pets. The box is the canvas's size (26 by 22 cells at 2px), so nothing moves when it mounts. */
export function Pet({ agent }: { agent: Agent }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const m = createMascot({ px: 2 });
    m.mount(host.current);
    m.setAgent(agent);
    return () => m.destroy();
  }, [agent]);
  return <div ref={host} className="relative h-11 w-13 shrink-0" aria-hidden="true" />;
}
