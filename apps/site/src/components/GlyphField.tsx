"use client";

import { startGlyphs } from "@app/lib/glyphs";
import { useEffect, useRef } from "react";

/** The app's own glyph field. Draws only while its host is on screen. */
export function GlyphField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    startGlyphs(canvas);
    // glyphs.ts stops drawing when its host has the "chatting" class (the app's home-to-chat fade);
    // the same switch stops it here once the window scrolls away, so it costs no CPU off screen.
    const io = new IntersectionObserver(([e]) => host.classList.toggle("chatting", !e.isIntersecting));
    io.observe(host);
    return () => io.disconnect();
  }, []);
  return <canvas ref={ref} className="aura" />;
}
