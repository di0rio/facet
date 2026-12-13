import { Check, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n/generated";
import { Reveal } from "./Reveal";
import { Words } from "./Words";

// The steps of one chat turn, in page order: each section opens on the next one.
const TURN = ["agents", "how", "features", "savings", "faq"] as const;
export type Step = (typeof TURN)[number];

/**
 * A section's opening rule, drawn like the status line of a turn in the app: a spinner while the
 * turn is still going, a check on the last step.
 */
export function TurnHead({ step }: { step: Step }) {
  const i = TURN.indexOf(step);
  const done = i === TURN.length - 1;
  return (
    <p className="mb-10 flex items-center gap-2.5 border-t border-line pt-3.5 text-[13px] font-medium text-fg-2 sm:mb-14">
      {done ? (
        <Check aria-hidden="true" className="size-3.5 text-primary" strokeWidth={3} />
      ) : (
        <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin text-primary [animation-duration:1.4s]" />
      )}
      {t.components.turn[step]}
    </p>
  );
}

/** A section head split in two: the title on the left, its lead on the right, bottoms aligned. */
export function SplitHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Reveal className="grid gap-6 md:grid-cols-12 md:items-end">
      <h2 className="text-balance font-serif text-[clamp(2.4rem,4.8vw,4.25rem)] leading-[1.02] tracking-[-0.015em] md:col-span-7">
        <Words text={title} />
      </h2>
      {children && <div className="after-words md:col-span-5 md:col-start-8">{children}</div>}
    </Reveal>
  );
}

/** The lead under a split head: short, even lines. */
export function Lead({ children }: { children: ReactNode }) {
  return <p className="max-w-[46ch] text-balance text-[17px] leading-relaxed text-fg-3">{children}</p>;
}

/** The page's column. */
export function Wrap({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-6xl ${className}`}>{children}</div>;
}

export function Section({ id, children, className = "" }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`section-glow relative isolate scroll-mt-20 px-5 py-24 sm:px-8 sm:py-32 ${className}`}>
      {children}
    </section>
  );
}
