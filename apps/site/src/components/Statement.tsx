"use client";

import { type MotionValue, motion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import { t } from "@/i18n/generated";

/** A paragraph that lights up word by word as it scrolls through the middle of the screen. */
export function Statement() {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.45"] });
  const words = t.components.statement.text.split(" ");
  return (
    <section className="px-5 py-32 sm:px-8 sm:py-44">
      <p
        ref={ref}
        className="mx-auto max-w-4xl text-pretty text-[clamp(28px,4.2vw,52px)] leading-[1.18] font-medium tracking-[-0.02em]"
      >
        {words.map((w, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sentence; the same word can repeat
          <Word key={`${w}-${i}`} progress={scrollYProgress} range={[i / words.length, (i + 1) / words.length]}>
            {w}
          </Word>
        ))}
      </p>
    </section>
  );
}

function Word({
  children,
  progress,
  range,
}: {
  children: string;
  progress: MotionValue<number>;
  range: [number, number];
}) {
  const opacity = useTransform(progress, range, [0.16, 1]);
  return (
    <>
      <motion.span style={{ opacity }}>{children}</motion.span>{" "}
    </>
  );
}
