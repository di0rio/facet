"use client";

import Lenis from "lenis";
import { useEffect } from "react";
import "lenis/dist/lenis.css";

export function SmoothScroll() {
  useEffect(() => {
    // Lite (software rendering): native scroll, because Lenis repaints a lerped frame every tick.
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("lite"))
      return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.11, anchors: { offset: -72 } });
    return () => lenis.destroy();
  }, []);
  return null;
}
