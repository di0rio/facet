"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { t } from "@/i18n/generated";
import { REPO_URL } from "@/lib/links";
import { Reveal } from "./Reveal";
import { Section, TurnHead, Wrap } from "./Section";
import { Words } from "./Words";

export function Faq({ downloadUrl }: { downloadUrl: string }) {
  const f = t.components.faq;
  const items = [f.plan, f.agents, f.missing, f.platforms, f.price, f.updates, f.privacy, f.import];
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set([0]));
  const base = useId();

  return (
    <Section id="faq">
      <Wrap>
        <TurnHead step="faq" />
      </Wrap>
      <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        {/* The heading stays in view while the list on the right is read. */}
        <div className="lg:sticky lg:top-32 lg:self-start">
          <Reveal>
            <h2 className="text-balance font-serif text-5xl leading-[1] tracking-[-0.02em] sm:text-6xl lg:text-7xl">
              <Words text={f.title} />
            </h2>
            <p className="after-words mt-6 max-w-[28ch] text-pretty text-xl leading-snug text-fg-3 sm:text-2xl">
              {f.sub}
            </p>
            <div className="after-words mt-8 flex flex-wrap gap-3">
              <a
                href={`${REPO_URL}/issues`}
                className="group inline-flex h-10 items-center gap-1 rounded-xl bg-fg pr-3 pl-4 text-sm font-medium text-bg transition-[opacity,transform] duration-150 ease-out hover:opacity-90 active:scale-[.97]"
              >
                {f.moreCta}
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 transition-transform duration-300 group-hover:translate-x-0.5"
                />
              </a>
              <a
                href={downloadUrl}
                className="inline-flex h-10 items-center rounded-xl border border-line px-4 text-sm font-medium text-fg transition-[background-color,transform] duration-150 ease-out hover:bg-hover active:scale-[.97]"
              >
                {t.components.nav.download}
              </a>
            </div>
          </Reveal>
        </div>

        <Reveal delay={100}>
          <div className="border-t border-line">
            {items.map((item, i) => (
              <Item
                key={item.q}
                q={item.q}
                a={item.a}
                open={open.has(i)}
                onToggle={() =>
                  setOpen((o) => {
                    const n = new Set(o);
                    if (!n.delete(i)) n.add(i);
                    return n;
                  })
                }
                id={`${base}-${i}`}
              />
            ))}
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

function Item({ q, a, open, onToggle, id }: { q: string; a: string; open: boolean; onToggle: () => void; id: string }) {
  return (
    <div className="border-b border-line">
      <h3>
        <button
          type="button"
          id={`${id}-btn`}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={onToggle}
          className="group flex w-full items-center gap-6 py-6 text-left outline-none focus-visible:ring-2 focus-visible:ring-fg/40 sm:py-7"
        >
          <span className="flex-1 text-pretty text-lg font-semibold leading-snug tracking-tight text-fg-2 transition-colors group-hover:text-fg group-aria-expanded:text-fg sm:text-xl">
            {q}
          </span>
          <span
            className={`grid size-9 shrink-0 place-items-center rounded-full transition-colors duration-300 ${open ? "bg-fg text-bg" : "bg-[color-mix(in_srgb,var(--fg)_8%,transparent)] text-fg"}`}
          >
            <ChevronDown
              aria-hidden="true"
              className={`size-4 transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
            />
          </span>
        </button>
      </h3>
      {/* grid-rows 0fr→1fr animates to the content's real height in CSS, without measuring or a spring
          that overshoots; the panel stays in the DOM so aria-controls always points somewhere; `inert` keeps a closed answer out of tab order and screen readers. */}
      <div
        id={`${id}-panel`}
        inert={!open}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
      >
        <div className="min-h-0 overflow-hidden">
          <p className="max-w-[62ch] text-pretty pb-7 text-base leading-relaxed text-fg-2 sm:text-[17px]">{a}</p>
        </div>
      </div>
    </div>
  );
}
