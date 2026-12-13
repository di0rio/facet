"use client";

import { KeyRound } from "lucide-react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import { t } from "@/i18n/generated";
import { AGENTS, COMMANDS } from "@/lib/agents";
import { Lead, Section, SplitHead, TurnHead, Wrap } from "./Section";

const W = 1000;
const ROW = 64;
const TOP = 70;
const MID = TOP + (ROW * (AGENTS.length - 1)) / 2;
const FACET_X = 150;
const PLAN_X = 850;
const PILL_X = 370;
const PILL_W = 260;

/** Facet, the six CLIs it starts, and the plans they sign in to; the wires draw as you scroll. */
export function HowItWorks() {
  const h = t.components.how;
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "center 0.5"] });
  const left = useTransform(scrollYProgress, [0, 0.6], [0, 1]);
  const right = useTransform(scrollYProgress, [0.4, 1], [0, 1]);
  // Once the wires are drawn, packets start running along them: the CLIs are live processes.
  const live = useTransform(scrollYProgress, [0.92, 1], [0, 1]);
  const reduced = useReducedMotion();

  return (
    <Section id="how">
      <Wrap>
        <TurnHead step="how" />
        <SplitHead title={h.title}>
          <Lead>{h.sub}</Lead>
        </SplitHead>
      </Wrap>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${W} ${TOP * 2 + ROW * (AGENTS.length - 1)}`}
          className="mx-auto mt-16 hidden w-full max-w-5xl sm:block"
          role="img"
          aria-label={`Facet → ${AGENTS.map((a) => COMMANDS[a]).join(", ")} → ${h.plans}`}
        >
          {AGENTS.map((a, i) => {
            const y = TOP + i * ROW;
            const toCli = `M${FACET_X + 46} ${MID} C ${FACET_X + 140} ${MID}, ${PILL_X - 90} ${y}, ${PILL_X} ${y}`;
            const toPlan = `M${PILL_X + PILL_W} ${y} C ${PILL_X + PILL_W + 90} ${y}, ${PLAN_X - 140} ${MID}, ${PLAN_X - 46} ${MID}`;
            return (
              <g key={a} data-agent={a}>
                <motion.path
                  d={toCli}
                  stroke="var(--primary)"
                  strokeOpacity={0.55}
                  fill="none"
                  style={{ pathLength: left }}
                />
                <motion.path
                  d={toPlan}
                  stroke="var(--primary)"
                  strokeOpacity={0.35}
                  strokeDasharray="4 6"
                  fill="none"
                  style={{ pathLength: right }}
                />
                {!reduced && (
                  <motion.g style={{ opacity: live }} className="packet">
                    <circle r={3} fill="var(--primary)">
                      <animateMotion dur={`${2.1 + i * 0.27}s`} repeatCount="indefinite" path={toCli} />
                    </circle>
                    <circle r={2.4} fill="var(--primary)">
                      <animateMotion
                        dur={`${2.6 + i * 0.19}s`}
                        begin={`${0.4 + i * 0.3}s`}
                        repeatCount="indefinite"
                        path={toPlan}
                      />
                    </circle>
                  </motion.g>
                )}
                <rect
                  x={PILL_X}
                  y={y - 20}
                  width={PILL_W}
                  height={40}
                  rx={20}
                  fill="var(--card)"
                  stroke="color-mix(in srgb, var(--primary) 45%, transparent)"
                />
                <circle cx={PILL_X + 22} cy={y} r={4} fill="var(--primary)" />
                <text x={PILL_X + 38} y={y + 5} fill="var(--fg)" fontSize={15} className="font-mono">
                  {COMMANDS[a]}
                </text>
              </g>
            );
          })}
          <circle cx={FACET_X} cy={MID} r={46} fill="var(--card)" stroke="var(--border)" />
          <image href="/mark.svg" x={FACET_X - 24} y={MID - 24} width={48} height={48} />
          <text x={FACET_X} y={MID + 76} textAnchor="middle" fill="var(--fg)" fontSize={18} className="font-serif">
            Facet
          </text>
          <text x={(FACET_X + PILL_X) / 2 + 20} y={TOP - 34} textAnchor="middle" fill="var(--fg-3)" fontSize={13}>
            {h.child}
          </text>
          <circle cx={PLAN_X} cy={MID} r={46} fill="var(--card)" stroke="var(--border)" />
          <KeyRound x={PLAN_X - 18} y={MID - 18} width={36} height={36} color="var(--primary)" strokeWidth={1.6} />
          <text x={PLAN_X} y={MID + 76} textAnchor="middle" fill="var(--fg)" fontSize={18} className="font-serif">
            {h.plans}
          </text>
        </svg>
      </div>
      {/* Phones: the same chain as a list, since the diagram's text would shrink below reading size. */}
      <ul className="mx-auto mt-12 grid max-w-sm gap-2 sm:hidden">
        {AGENTS.map((a) => (
          <li
            key={a}
            data-agent={a}
            className="flex items-center gap-3 rounded-full border border-line bg-card px-4 py-2.5"
          >
            <span className="size-2 rounded-full bg-primary" />
            <code className="font-mono text-sm">{COMMANDS[a]}</code>
          </li>
        ))}
      </ul>
    </Section>
  );
}
