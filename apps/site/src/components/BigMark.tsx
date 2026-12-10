"use client";

import { motion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";

/** The closing word: a huge "Facet" in the agent's rim colours that rises out of the page's end. */
export function BigMark() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end end"] });
  const y = useTransform(scrollYProgress, [0, 1], ["45%", "0%"]);
  const opacity = useTransform(scrollYProgress, [0, 0.7], [0, 1]);
  return (
    <div ref={ref} aria-hidden="true" className="pointer-events-none relative mt-10 overflow-hidden select-none">
      <motion.p
        style={{ y, opacity }}
        className="bigmark text-center font-serif text-[clamp(120px,27vw,440px)] leading-[0.78] tracking-[-0.03em]"
      >
        Facet
      </motion.p>
    </div>
  );
}
