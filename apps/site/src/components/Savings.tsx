"use client";

import { ArrowUpRight, SquareTerminal } from "lucide-react";
import { animate, useInView, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { getLocale, t } from "@/i18n/generated";
import { COMPARATIVO_URL } from "@/lib/links";
import { Reveal } from "./Reveal";
import { Lead, Section, SplitHead, TurnHead, Wrap } from "./Section";

const tag = () => (getLocale() === "pt" ? "pt-BR" : "en-US");
const usd = (n: number) => n.toLocaleString(tag(), { style: "currency", currency: "USD" });
const num = (n: number) => `~${n.toLocaleString(tag())}`;

/**
 * Terminal against Facet as a table set on the page between rules, the Facet column lit in the agent's colour.
 * Measured numbers from the README ("How much it saves"); never round them up for effect.
 */
export function Savings() {
  const s = t.components.savings;
  const rows = [
    { label: s.editLabel, how: s.editHow, term: 0.2, facet: 0.08, fmt: usd },
    { label: s.refactorLabel, how: s.refactorHow, term: 1.28, facet: 0.74, fmt: usd },
    { label: s.contextLabel, how: s.contextHow, term: 61_500, facet: 1_900, fmt: num },
  ];
  const ref = useRef<HTMLTableElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const reduced = useReducedMotion();
  const grown = seen || !!reduced;

  return (
    <Section id="savings">
      <Wrap>
        <TurnHead step="savings" />
        <SplitHead title={s.title}>
          <Lead>{s.sub}</Lead>
        </SplitHead>
      </Wrap>
      <Reveal className="mx-auto mt-14 max-w-6xl">
        <table ref={ref} className="w-full border-collapse border-y border-line text-left">
          <thead>
            <tr className="text-[13px]">
              <td className="w-[38%] py-4 pr-4" />
              <th scope="col" className="px-3 py-4 font-medium text-fg-3 sm:px-6">
                <span className="flex items-center gap-2">
                  <SquareTerminal aria-hidden="true" className="size-4" />
                  Terminal
                </span>
              </th>
              <th
                scope="col"
                className="bg-[color-mix(in_srgb,var(--primary)_7%,transparent)] px-3 py-4 font-medium text-fg sm:px-6"
              >
                <span className="flex items-center gap-2">
                  <Image src="/mark.svg" alt="" width={16} height={16} className="size-4" />
                  Facet
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const delta = Math.round((1 - r.facet / r.term) * 100);
              return (
                <tr key={r.label} className="border-t border-line align-top">
                  <th scope="row" className="py-6 pr-4 font-normal sm:py-8">
                    <span className="block text-pretty text-[15px] leading-snug text-fg sm:text-base">{r.label}</span>
                    <span className="mt-1.5 block text-[12.5px] text-fg-3">{r.how}</span>
                  </th>
                  <td className="px-3 py-6 sm:px-6 sm:py-8">
                    <span className="block font-serif text-3xl leading-none tracking-[-0.02em] text-fg-3 tabular-nums sm:text-5xl">
                      {r.fmt(r.term)}
                    </span>
                    <Bar width={grown ? 100 : 0} />
                  </td>
                  <td className="bg-[color-mix(in_srgb,var(--primary)_7%,transparent)] px-3 py-6 sm:px-6 sm:py-8">
                    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="font-serif text-3xl leading-none tracking-[-0.02em] text-fg tabular-nums sm:text-5xl">
                        {r.fmt(r.facet)}
                      </span>
                      <Delta value={delta} run={seen && !reduced} />
                    </span>
                    <Bar width={grown ? Math.max(2, (r.facet / r.term) * 100) : 0} lit />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Reveal>
      <Reveal className="mx-auto mt-6 flex max-w-6xl">
        <a
          href={COMPARATIVO_URL}
          className="group inline-flex items-center gap-1.5 text-sm text-fg-2 underline decoration-line underline-offset-4 transition-colors hover:text-fg hover:decoration-fg-3"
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

function Bar({ width, lit = false }: { width: number; lit?: boolean }) {
  return (
    <span className="mt-4 block h-1.5 overflow-hidden rounded-full bg-hover">
      <span
        className={`block h-full rounded-full transition-[width] duration-[1600ms] ease-[var(--ease)] ${lit ? "bg-[linear-gradient(90deg,var(--rim-3),var(--primary))] delay-200" : "bg-fg/25"}`}
        style={{ width: `${width}%` }}
      />
    </span>
  );
}

/** The saving as a pill that counts up the first time the table is seen; server HTML has the real number. */
function Delta({ value, run }: { value: number; run: boolean }) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (!run) return;
    // A fixed-length ease-out from near the value, never from 0, so it never sits on a wrong number.
    const c = animate(value * 0.6, value, {
      duration: 1.6,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setShown(Math.round(v)),
    });
    return () => c.stop();
  }, [run, value]);
  return (
    <span className="rounded-full border border-[color-mix(in_srgb,var(--primary)_45%,transparent)] px-2 py-0.5 text-[12.5px] font-medium text-primary tabular-nums">
      −{shown}%
    </span>
  );
}
