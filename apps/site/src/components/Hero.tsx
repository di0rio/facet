"use client";

import { Download } from "lucide-react";
import { useInView, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENTS, type Agent } from "@/lib/agents";
import { FacetWindow } from "./FacetWindow";
import { GithubIcon } from "./icons";
import { Magnetic } from "./Magnetic";

type Props = {
  downloadUrl: string;
  osName: string | null;
  sourceUrl: string;
};

const CYCLE_MS = 3200;

export function Hero({ downloadUrl, osName, sourceUrl }: Props) {
  const h = t.components.hero;
  const [agent, setAgent] = useState<Agent>("claude");
  // Auto-cycling stops for good once the visitor picks an agent: their pick should stay put.
  const [picked, setPicked] = useState(false);
  const [hover, setHover] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { amount: 0.25 });
  const reduced = useReducedMotion();

  useEffect(() => {
    // Under reduced motion the whole page re-tinting every few seconds is too much: it stays put.
    if (picked || hover || !inView || reduced) return;
    const id = setInterval(() => setAgent((a) => AGENTS[(AGENTS.indexOf(a) + 1) % AGENTS.length]), CYCLE_MS);
    return () => clearInterval(id);
  }, [picked, hover, inView, reduced]);

  // The whole page follows the hero's agent, the same way the app's window does.
  useEffect(() => {
    document.documentElement.dataset.agent = agent;
  }, [agent]);

  const pick = (a: Agent) => {
    setPicked(true);
    setAgent(a);
  };

  let i = 0;
  const words = (line: string) =>
    line.split(" ").map((w, n) => (
      <Fragment key={`${w}-${i}`}>
        {n > 0 && " "}
        <span className="kw" style={{ "--i": i++ } as React.CSSProperties}>
          {w}
        </span>
      </Fragment>
    ));

  return (
    <section ref={ref} id="top" className="relative isolate overflow-x-clip px-5 pt-28 sm:px-8 sm:pt-32">
      <Aura />
      <div className="mx-auto max-w-5xl text-center">
        <h1 className="font-serif text-[clamp(54px,8.4vw,118px)] leading-[0.94] tracking-[-0.02em] text-balance">
          <span className="block">{words(h.line1)}</span>
          <span className="block italic">{words(h.line2)}</span>
        </h1>
        <p
          className="rise-in mx-auto mt-6 max-w-2xl text-pretty text-lg leading-relaxed text-fg-2 sm:text-xl"
          style={{ "--d": "900ms" } as React.CSSProperties}
        >
          {h.sub}
        </p>
        <div
          className="rise-in mx-auto mt-8 flex max-w-xs flex-col gap-3 sm:max-w-none sm:flex-row sm:flex-wrap sm:justify-center"
          style={{ "--d": "1050ms" } as React.CSSProperties}
        >
          <Magnetic>
            <a
              href={downloadUrl}
              className="group relative inline-flex h-12 w-full items-center justify-center gap-2 sm:w-auto overflow-hidden rounded-full bg-fg px-6 font-medium text-bg shadow-[0_0_0_1px_rgba(255,255,255,.1),0_10px_40px_-10px_var(--primary)] transition-transform duration-150 ease-[var(--press)] active:scale-[.96]"
            >
              {/* A sheen that crosses the button on hover. */}
              <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent)] opacity-0 transition-[translate,opacity] duration-700 ease-[var(--ease)] group-hover:translate-x-[510%] group-hover:opacity-100" />
              <Download className="size-[18px] transition-transform duration-300 ease-[var(--spring)] group-hover:translate-y-0.5" />
              {osName ? h.downloadFor({ os: osName }) : h.downloadAny}
            </a>
          </Magnetic>
          <Magnetic>
            <a
              href={sourceUrl}
              className="glass inline-flex h-12 w-full items-center justify-center gap-2 sm:w-auto rounded-full px-6 font-medium transition-[background-color,transform] duration-150 hover:bg-hover active:scale-[.96]"
            >
              <GithubIcon className="size-[18px]" />
              {h.source}
            </a>
          </Magnetic>
        </div>
        <p
          className="rise-in mt-5 text-balance text-[13px] text-fg-3"
          style={{ "--d": "1150ms" } as React.CSSProperties}
        >
          {h.meta}
        </p>
      </div>

      <FacetWindow agent={agent} onPick={pick} onHover={setHover} />
    </section>
  );
}

/** Slow blobs in the agent's rim colours; they cross-fade with the theme. */
function Aura() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[1100px] overflow-hidden">
      <div className="aura-blob left-[8%] top-[-10%] size-[620px] [--c:var(--rim-1)] opacity-50" />
      <div
        className="aura-blob right-[4%] top-[6%] size-[520px] [--c:var(--rim-2)] opacity-40"
        style={{ animationDelay: "-6s" }}
      />
      <div
        className="aura-blob left-[34%] top-[34%] size-[560px] [--c:var(--rim-3)] opacity-35"
        style={{ animationDelay: "-11s" }}
      />
      <div className="grain absolute inset-0" />
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-bg" />
    </div>
  );
}
