"use client";

import { motion, useMotionValueEvent, useScroll } from "motion/react";
import { type ReactNode, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, type Agent } from "@/lib/agents";
import { ContextDemo, ModelDemo, PermissionDemo } from "./Demos";
import { Reveal } from "./Reveal";
import { Section, SectionHead } from "./Section";

export function Features() {
  const f = t.components.features;
  return (
    <Section>
      <SectionHead kicker={f.kicker} title={f.title} />
      {/* Two rows of equal height on lg so every demo fills its card with no dead space. */}
      <div className="mx-auto mt-16 grid max-w-6xl grid-cols-1 gap-4 lg:grid-cols-12 lg:[grid-auto-rows:540px]">
        <Card className="lg:col-span-7" n="01" minH="min-h-96 sm:min-h-80" title={f.splitTitle} body={f.splitBody}>
          <SplitDemo />
        </Card>
        <Card className="lg:col-span-5" n="02" title={f.chatTitle} body={f.chatBody}>
          <ContextDemo />
        </Card>
        <Card className="lg:col-span-5" n="03" title={f.codeTitle} body={f.codeBody}>
          <PermissionDemo />
        </Card>
        <Card
          className="lg:col-span-7"
          n="04"
          minH="min-h-[34rem] sm:min-h-80"
          title={f.modelsTitle}
          body={f.modelsBody}
        >
          <ModelDemo />
        </Card>
      </div>
    </Section>
  );
}

/** Copy on top, the demo as the hero below it; each demo owns its edges (most bleed off the card). */
function Card({
  className = "",
  n,
  minH = "min-h-80",
  title,
  body,
  children,
}: {
  className?: string;
  n: string;
  /** Height of the demo area on mobile, where the cards stack and the demo cannot stretch. */
  minH?: string;
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <Reveal className={`${className} min-w-0`}>
      <article className="glass spot rim flex h-full flex-col overflow-hidden rounded-3xl">
        <header className="px-6 pt-7 sm:px-8 sm:pt-8">
          <p className="font-mono text-[12px] tracking-[0.12em] text-fg-3">{n}</p>
          <h3 className="mt-3 text-balance text-2xl font-semibold tracking-[-0.02em] sm:text-[28px] sm:leading-[1.15]">
            {title}
          </h3>
          <p className="mt-3 max-w-[46ch] text-pretty text-[15px] leading-relaxed text-fg-2">{body}</p>
        </header>
        <div className={`relative mt-7 flex-1 sm:mt-8 ${minH}`}>{children}</div>
      </article>
    </Reveal>
  );
}

const PANES: Agent[] = ["claude", "codex", "gemini", "cursor"];
// Pane grid areas for each step: one chat, a vertical split, then the 2×2 grid.
const LAYOUTS = [
  ["1 / 1 / 3 / 3", null, null, null],
  ["1 / 1 / 3 / 2", "1 / 2 / 3 / 3", null, null],
  ["1 / 1 / 2 / 2", "1 / 2 / 2 / 3", "2 / 1 / 3 / 2", "2 / 2 / 3 / 3"],
] as const;

/** One chat splits into two, then four, as the card scrolls by; each pane keeps its agent's colours. */
function SplitDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [focus, setFocus] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.9", "end 0.5"] });
  useMotionValueEvent(scrollYProgress, "change", (p) => setStep(p < 0.3 ? 0 : p < 0.65 ? 1 : 2));
  return (
    <div ref={ref} className="absolute inset-0 grid grid-cols-2 grid-rows-2 gap-2.5 px-6 pb-6 sm:px-8 sm:pb-8">
      {PANES.map((a, i) => {
        const area = LAYOUTS[step][i];
        if (!area) return null;
        return (
          // Click a pane to focus it, like the app: the focused pane gets its agent's ring.
          <motion.button
            type="button"
            key={a}
            layout
            data-agent={a}
            aria-pressed={focus === i}
            aria-label={AGENT_NAMES[a]}
            onClick={() => setFocus(i)}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 28 }}
            style={{ gridArea: area }}
            className="relative flex min-h-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-line bg-bg text-left transition-shadow duration-300 aria-pressed:shadow-[0_0_0_1px_color-mix(in_srgb,var(--primary)_60%,transparent),0_0_30px_-8px_var(--primary)]"
          >
            <span className="flex h-7 items-center gap-2 border-b border-line px-3 text-[11px] text-fg-3">
              <span className="size-1.5 rounded-full bg-primary" />
              {AGENT_NAMES[a]}
            </span>
            {/* A chat's shape, not its words: a question, a reply, a tool pill, the composer. */}
            <span className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3 [&>*]:shrink-0">
              <span className="h-5 w-2/5 self-end rounded-full bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]" />
              <span className="mt-1 h-1.5 w-11/12 rounded-full bg-hover" />
              <span className="h-1.5 w-3/4 rounded-full bg-hover" />
              <span className="flex h-6 w-1/2 items-center gap-1.5 rounded-full border border-line px-2">
                <span className="size-2 animate-pulse rounded-full bg-primary" />
                <span className="h-1.5 flex-1 rounded-full bg-hover" />
              </span>
              <span className="h-1.5 w-5/6 rounded-full bg-hover" />
              <span className="h-1.5 w-2/3 rounded-full bg-hover" />
              <span className="h-1.5 w-1/2 rounded-full bg-hover" />
            </span>
            <span className="rim m-2 mt-auto block h-9 shrink-0 rounded-xl border border-line bg-card" />
          </motion.button>
        );
      })}
    </div>
  );
}
