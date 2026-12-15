"use client";

import { useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { Pet } from "./Pet";
import { Head, Section } from "./Section";

// What the pet thinks in: code-ish glyphs, more of them and faster the higher the effort.
const GLYPHS = "{}<>/*=+#λΣ∂∫≈∴◇01";
const LEVELS = [
  { chars: 6, tick: 600 },
  { chars: 48, tick: 260 },
  { chars: 200, tick: 110 },
];
const MODES = ["idle", "reading", "working"] as const;
const scramble = (n: number) =>
  Array.from({ length: n }, () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]).join("");

/** Two columns split by a hairline: the effort a visitor can turn up, and what Chat mode leaves out. */
export function Effort() {
  const e = t.components.effort;
  const names = [e.low, e.medium, e.high];
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref);
  const reduced = useReducedMotion();
  const [level, setLevel] = useState(1);
  // The mark glides to a clicked level; from the keyboard it is just there.
  const [typed, setTyped] = useState(false);
  const [thought, setThought] = useState("");

  useEffect(() => {
    const { chars, tick } = LEVELS[level];
    setThought(scramble(chars));
    if (!seen || reduced) return;
    const id = setInterval(() => setThought(scramble(chars)), tick);
    return () => clearInterval(id);
  }, [level, seen, reduced]);

  return (
    <Section agent="cursor">
      <Head title={e.title} rest={e.rest} />
      <div className="mt-12 grid border-t border-line sm:mt-16 lg:grid-cols-2">
        <div ref={ref} className="flex flex-col py-10 lg:border-r lg:border-line lg:pr-12">
          <div className="flex h-56 items-end gap-5">
            <Pet agent="cursor" px={5} mode={MODES[level]} className="h-[110px] w-[130px] shrink-0" />
            <p
              aria-hidden="true"
              className="max-h-full min-w-0 flex-1 self-center overflow-hidden break-all font-mono text-sm leading-6 text-primary"
            >
              {thought}
            </p>
          </div>
          <fieldset
            onKeyDown={() => setTyped(true)}
            onPointerDown={() => setTyped(false)}
            className="relative mt-8 grid grid-cols-3 border-t border-line"
          >
            <legend className="sr-only">{e.label}</legend>
            <span
              aria-hidden="true"
              style={{ transform: `translateX(${level * 100}%)` }}
              className={`absolute -top-px left-0 h-0.5 w-1/3 bg-primary ease-[var(--ease)] motion-reduce:transition-none ${typed ? "" : "transition-transform duration-200"}`}
            />
            {names.map((name, i) => (
              <label
                key={name}
                className="cursor-pointer pt-3 text-muted hover:text-fg has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-primary"
              >
                <input
                  type="radio"
                  name="effort"
                  checked={level === i}
                  onChange={() => setLevel(i)}
                  className="sr-only"
                />
                {name}
              </label>
            ))}
          </fieldset>
          <p className="mt-8 max-w-[46ch] text-pretty text-muted">
            <b className="font-medium text-fg">{e.modelsTitle}</b> {e.modelsBody}
          </p>
        </div>
        <div className="flex flex-col border-t border-line py-10 lg:border-t-0 lg:pl-12">
          <ul className="flex flex-1 flex-col justify-center gap-1 text-3xl font-semibold tracking-[-0.03em] text-muted sm:text-4xl">
            {[e.mcp, e.plugins, e.files].map((x) => (
              <li key={x} className="line-through decoration-primary decoration-2">
                {x}
              </li>
            ))}
            <li className="text-fg">{e.message}</li>
          </ul>
          <p className="mt-8 max-w-[46ch] text-pretty text-muted">
            <b className="font-medium text-fg">{e.chatTitle}</b> {e.chatBody}
          </p>
        </div>
      </div>
    </Section>
  );
}
