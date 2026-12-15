"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { t } from "@/i18n/generated";
import { Head, Section } from "./Section";

// Illustrative lines: the shape of the app's diff, not a real change.
const DIFF = [
  { n: 12, sign: " ", text: "export function parse(line?: string) {" },
  { n: 13, sign: "-", text: "  if (!line) return null;" },
  { n: 13, sign: "+", text: "  if (!line?.trim()) return null;" },
  { n: 14, sign: " ", text: "  return tokens(line);" },
  { n: 15, sign: " ", text: "}" },
];

// The question and its receipt trade places; a touch of blur makes them read as one thing changing.
const SWAP = {
  initial: { opacity: 0, filter: "blur(2px)" },
  animate: { opacity: 1, filter: "blur(0px)" },
  exit: { opacity: 0, filter: "blur(2px)", transition: { duration: 0.12 } },
  transition: { duration: 0.18 },
  className: "flex flex-wrap items-center gap-3",
};

/** Code mode's question, set straight on the page. Answer it and the losing line folds away. */
export function CodeMode() {
  const c = t.components.codeMode;
  const m = t.components.mock;
  const [answer, setAnswer] = useState<"allowed" | "denied" | null>(null);
  const gone = answer === "allowed" ? "-" : answer === "denied" ? "+" : null;
  return (
    <Section agent="codex">
      <Head title={c.title} rest={c.rest}>
        {c.body}
      </Head>
      <div className="mt-12 font-mono text-[clamp(0.75rem,1.9vw,1.5rem)] leading-[2] sm:mt-16">
        {DIFF.map((l) => {
          const changed = l.sign !== " ";
          const open = changed && !answer;
          return (
            <div
              key={`${l.n}${l.sign}`}
              className={`fold ${l.sign === gone ? "fold-gone" : ""} ${changed ? "text-fg" : "text-muted"}`}
            >
              <div
                className={`grid min-h-0 grid-cols-[3ch_2ch_1fr] overflow-hidden whitespace-pre transition-colors duration-200 ${open && l.sign === "+" ? "bg-fill" : ""} ${open && l.sign === "-" ? "text-danger" : ""}`}
              >
                <span className="select-none text-muted">{l.n}</span>
                <span className="select-none">{open ? l.sign : " "}</span>
                <span>{l.text}</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="relative mt-8 min-h-11" aria-live="polite">
        <AnimatePresence initial={false} mode="popLayout">
          {answer ? (
            <motion.div key="receipt" {...SWAP}>
              <span>
                {answer === "allowed" ? m.allowed({ title: "src/parse.ts" }) : m.denied({ title: "src/parse.ts" })}
              </span>
              <button
                type="button"
                onClick={() => setAnswer(null)}
                className="px-2 py-2.5 text-muted underline decoration-line underline-offset-4 hover:text-fg"
              >
                {m.again}
              </button>
            </motion.div>
          ) : (
            <motion.div key="question" {...SWAP}>
              <span className="mr-3 text-muted">{m.asks({ agent: "Codex" })}</span>
              <button
                type="button"
                onClick={() => setAnswer("allowed")}
                className="press rounded-lg bg-fg px-4 py-2.5 font-medium text-bg"
              >
                {m.allow}
              </button>
              <button
                type="button"
                onClick={() => setAnswer("denied")}
                className="press rounded-lg bg-fill px-4 py-2.5"
              >
                {m.deny}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Section>
  );
}
