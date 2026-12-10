"use client";

import { useEffect } from "react";

/**
 * One listener for the whole page: whatever `.spot` element is under the pointer gets
 * --rim-x/--rim-y, so its rim light and glow follow the cursor (the app's composer does the same).
 */
export function PointerLight() {
  useEffect(() => {
    if (matchMedia("(pointer: coarse)").matches) return;
    const move = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>(".spot");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--rim-x", `${e.clientX - r.left}px`);
      el.style.setProperty("--rim-y", `${e.clientY - r.top}px`);
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => document.removeEventListener("pointermove", move);
  }, []);
  return null;
}
