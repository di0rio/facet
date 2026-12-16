"use client";

import { useInView } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Agent } from "@/lib/agents";
import { GAP, TITLE } from "@/lib/layout";
import { Pet } from "./Pet";

/** The page's column. */
export function Wrap({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1240px] px-5 sm:px-8 ${className}`}>{children}</div>;
}

/** A section's title on the left of the column, its text on the right, both standing on one line. */
export function Opening({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-4 lg:grid-cols-12 lg:items-end">
      <h2 className={`${TITLE} lg:col-span-7`}>{title}</h2>
      <p className="max-w-[46ch] text-pretty text-muted lg:col-span-5 lg:pb-1.5">{children}</p>
    </div>
  );
}

/**
 * Each section belongs to an agent: its pet stands on the rule that opens it and hops the first
 * time the section comes up, and its accent is the section's. The page itself keeps one colour.
 */
export function Section({
  agent,
  pet = true,
  after,
  children,
}: {
  agent: Agent;
  /** Off where the section shows the same pet itself. */
  pet?: boolean;
  /** Full-width content that still belongs to the section. */
  after?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const here = useInView(ref, { once: true, margin: "-50% 0px -50% 0px" });
  const [cheer, setCheer] = useState(0);
  useEffect(() => {
    if (here) setCheer((c) => c + 1);
  }, [here]);
  return (
    <section ref={ref} data-agent={agent} className={GAP}>
      <Wrap>
        <div className="relative border-t border-line">
          {pet && <Pet agent={agent} cheer={cheer} className="absolute right-0 bottom-full h-[66px] w-[78px]" />}
        </div>
        {children}
      </Wrap>
      {after}
    </section>
  );
}

/** The claim, then the rest of the thought a shade quieter, with the detail set to the right. */
export function Head({ title, rest, children }: { title: string; rest?: string; children?: ReactNode }) {
  return (
    <div className="grid gap-6 pt-12 sm:pt-16 lg:grid-cols-12 lg:items-end">
      <h2 className="text-balance text-3xl font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[2.75rem] lg:col-span-7">
        <span className="block">{title}</span>
        {rest && <span className="block text-muted">{rest}</span>}
      </h2>
      {children && <p className="max-w-[46ch] text-pretty text-muted lg:col-span-5">{children}</p>}
    </div>
  );
}
