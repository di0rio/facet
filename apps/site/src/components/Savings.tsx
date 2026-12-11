"use client";

import { ArrowUpRight } from "lucide-react";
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
      {/* One dominant stat spanning both rows, two secondary ones stacked beside it. */}
      <div className="mx-auto mt-16 grid max-w-6xl grid-cols-1 gap-4 lg:grid-cols-12">
        <Stat
          className="lg:col-span-7 lg:row-span-2"
          big
          n="01"
          value={60}
          prefix="−"
          suffix="%"
          body={s.edit}
          bars={[0.2, 0.08]}
          money
        />
        <Stat
          className="lg:col-span-5"
          n="02"
          value={42}
          prefix="−"
          suffix="%"
          body={s.refactor}
          bars={[1.28, 0.74]}
          money
        />
        <Stat className="lg:col-span-5" n="03" value={1900} prefix="~" body={s.context} bars={[61500, 1900]} />
      </div>
      <Reveal className="mt-10 flex justify-center">
        <a
          href={COMPARATIVO_URL}
          className="glass group inline-flex items-center gap-2 rounded-full py-2.5 pr-3.5 pl-5 text-sm text-fg-2 transition-colors hover:text-fg"
        >
          {s.method}
          <ArrowUpRight
            size={16}
            className="text-primary transition-transform duration-300 ease-[var(--ease)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          />
        </a>
      </Reveal>
    </Section>
  );
}

const tag = () => (getLocale() === "pt" ? "pt-BR" : "en-US");
const usd = (n: number) => n.toLocaleString(tag(), { style: "currency", currency: "USD" });
const num = (n: number) => n.toLocaleString(tag());

/** A hero number that counts up the first time it is seen, over Terminal and Facet bars that grow in. */
function Stat({
  className = "",
  big = false,
  n,
  value,
  prefix = "",
  suffix = "",
  body,
  bars,
  money = false,
}: {
  className?: string;
  /** The dominant card: a larger number and room around it. */
  big?: boolean;
  n: string;
  value: number;
  prefix?: string;
  suffix?: string;
  body: string;
  /** Terminal and Facet, the two measured amounts the number comes from. */
  bars: [number, number];
  money?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const reduced = useReducedMotion();
  // Server HTML shows the real number; the count runs once the stat is seen.
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (!seen || reduced) return;
    // A fixed-length ease-out, not a spring: a slow spring tail sat on wrong numbers (−59%) for seconds.
    // Starts near the value already on screen, so it never drops to 0 before counting.
    const c = animate(value * 0.6, value, {
      duration: 1.6,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setShown(Math.max(0, Math.round(v))),
    });
    return () => c.stop();
  }, [seen, reduced, value]);
  return (
    <Reveal className={`${className} min-w-0`}>
      <article
        ref={ref}
        className={`glass spot rim flex h-full flex-col overflow-hidden rounded-3xl px-6 py-7 sm:px-8 sm:py-8 ${big ? "lg:justify-between lg:p-12" : ""}`}
      >
        {big && (
          // Faint glow behind the hero number, in the agent's colour.
          <span
            aria-hidden
            className="pointer-events-none absolute -top-24 -left-24 -z-10 size-[28rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--primary)_16%,transparent),transparent)]"
          />
        )}
        <div>
          <p className="font-mono text-[12px] tracking-[0.12em] text-fg-3">{n}</p>
          <p
            className={`mt-4 font-serif leading-[0.95] tracking-[-0.03em] tabular-nums text-fg ${big ? "text-[5.5rem] sm:text-[8rem] lg:text-[15rem] xl:text-[17rem]" : "text-7xl sm:text-8xl"}`}
          >
            {prefix}
            {num(shown)}
            {suffix}
          </p>
          <p
            className={`mt-5 text-pretty leading-relaxed text-fg-2 ${big ? "max-w-[44ch] text-base lg:text-lg" : "text-[15px]"}`}
          >
            {body}
          </p>
        </div>
        <div className={`grid gap-4 ${big ? "mt-12 gap-6" : "mt-8"}`}>
          {(["Terminal", "Facet"] as const).map((who, k) => (
            <div key={who}>
              <div className="mb-2 flex items-baseline justify-between text-[13px]">
                <span className={k ? "font-medium text-fg" : "text-fg-3"}>{who}</span>
                <span className={`tabular-nums ${k ? "text-fg" : "text-fg-3"}`}>
                  {money ? usd(bars[k]) : `~${num(bars[k])}`}
                </span>
              </div>
              <span className={`block overflow-hidden rounded-full bg-hover ${big ? "h-4" : "h-2"}`}>
                <span
                  className={`block h-full rounded-full transition-[width] duration-[1600ms] ease-[var(--ease)] ${k ? "bg-[linear-gradient(90deg,var(--rim-3),var(--primary))] shadow-[0_0_18px_var(--rim-spot)]" : "bg-fg/25"}`}
                  style={{
                    width: seen || reduced ? `${Math.max(2, (bars[k] / bars[0]) * 100)}%` : "0%",
                    transitionDelay: k ? "250ms" : "0ms",
                  }}
                />
              </span>
            </div>
          ))}
        </div>
      </article>
    </Reveal>
  );
}
