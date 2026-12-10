import type { ReactNode } from "react";
import { Reveal } from "./Reveal";
import { Words } from "./Words";

export function SectionHead({ kicker, title, sub }: { kicker: string; title: string; sub?: string }) {
  return (
    <Reveal className="mx-auto max-w-3xl text-center">
      <p className="after-words inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-primary">
        <span className="h-px w-6 bg-[linear-gradient(90deg,transparent,var(--primary))]" />
        {kicker}
        <span className="h-px w-6 bg-[linear-gradient(90deg,var(--primary),transparent)]" />
      </p>
      <h2 className="mt-4 text-balance font-serif text-5xl leading-[1.02] tracking-[-0.01em] sm:text-7xl">
        <Words text={title} />
      </h2>
      {sub && <p className="after-words mx-auto mt-6 max-w-2xl text-pretty text-lg leading-relaxed text-fg-3">{sub}</p>}
    </Reveal>
  );
}

export function Section({ id, children, className = "" }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`section-glow relative isolate scroll-mt-20 px-5 py-24 sm:px-8 sm:py-32 ${className}`}>
      {children}
    </section>
  );
}
