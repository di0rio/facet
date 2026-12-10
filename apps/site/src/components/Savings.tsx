"use client";

import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { getLocale, t } from "@/i18n/generated";
import { COMPARATIVO_URL } from "@/lib/links";
import { Reveal } from "./Reveal";
import { Section, SectionHead } from "./Section";

// Measured numbers from the README ("How much it saves"); never round them up for effect.
export function Savings() {
  const s = t.components.savings;
  return (
    <Section id="savings">
      <SectionHead kicker={s.kicker} title={s.title} sub={s.sub} />
      <div className="mx-auto mt-16 grid max-w-6xl grid-cols-1 border-y border-line md:grid-cols-3">
        <Stat value={60} prefix="−" suffix="%" body={s.edit} bars={[0.2, 0.08]} money />
        <Stat value={42} prefix="−" suffix="%" body={s.refactor} bars={[1.28, 0.74]} money />
        <Stat value={1900} prefix="~" body={s.context} bars={[61500, 1900]} />
      </div>
      <Reveal className="mt-8 text-center">
        <a
          href={COMPARATIVO_URL}
          className="text-sm text-fg-3 underline decoration-line underline-offset-4 hover:text-fg"
        >
          {s.method}
        </a>
      </Reveal>
    </Section>
  );
}

const tag = () => (getLocale() === "pt" ? "pt-BR" : "en-US");
const usd = (n: number) => n.toLocaleString(tag(), { style: "currency", currency: "USD" });
const num = (n: number) => n.toLocaleString(tag());

/** A number that springs up from zero the first time it is seen. */
function Stat({
  value,
  prefix = "",
  suffix = "",
  body,
  bars,
  money = false,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  body: string;
  /** Terminal and Facet, the two measured amounts the number comes from. */
  bars: [number, number];
  money?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const reduced = useReducedMotion();
  // Server HTML shows the real number; it only drops to 0 for the count once the stat is seen.
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (!seen || reduced) return;
    // A fixed-length ease-out, not a spring: a slow spring tail sat on wrong numbers (−59%) for seconds.
    const c = animate(0, value, {
      duration: 1.4,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setShown(Math.max(0, Math.round(v))),
    });
    return () => c.stop();
  }, [seen, reduced, value]);
  return (
    <div ref={ref} className="border-line px-6 py-10 not-first:border-t md:not-first:border-t-0 md:not-first:border-l">
      <p className="font-serif text-7xl leading-none tracking-[-0.02em] tabular-nums text-fg">
        {prefix}
        {num(shown)}
        {suffix}
      </p>
      <div className="mt-7 grid gap-2.5">
        {(["Terminal", "Facet"] as const).map((who, k) => (
          <div key={who} className="grid grid-cols-[64px_1fr_auto] items-center gap-3 text-[12px]">
            <span className={k ? "text-fg" : "text-fg-3"}>{who}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-hover">
              <span
                className={`block h-full rounded-full transition-[width] duration-[1400ms] ease-[var(--ease)] ${k ? "bg-[linear-gradient(90deg,var(--rim-3),var(--primary))] shadow-[0_0_12px_var(--rim-spot)]" : "bg-fg/25"}`}
                style={{ width: seen || reduced ? `${Math.max(2, (bars[k] / bars[0]) * 100)}%` : "0%" }}
              />
            </span>
            <span className="tabular-nums text-fg-3">{money ? usd(bars[k]) : `~${num(bars[k])}`}</span>
          </div>
        ))}
      </div>
      <p className="mt-6 text-pretty leading-relaxed text-fg-3">{body}</p>
    </div>
  );
}
