"use client";

import { useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent } from "@/lib/agents";
import { REPO_URL } from "@/lib/links";
import { Clip } from "./Clip";
import { Download } from "./Download";
import { Pet } from "./Pet";
import { Wrap } from "./Section";
import { Sky } from "./Sky";

/** The page opens under the app's aurora, in all six companies' colours. Pick a pet and the sky is its own. */
export function Hero({ downloadUrl, osName }: { downloadUrl: string; osName: string | null }) {
  const h = t.components.hero;
  const [look, setLook] = useState<Agent | "all">("all");
  const [cheer, setCheer] = useState(0);
  return (
    <section className="hero relative overflow-x-clip">
      <Sky look={look} className="hero-sky absolute inset-x-0" />
      <Wrap className="relative">
        <div className="gap-8 lg:grid lg:grid-cols-12 lg:items-end">
          <h1 className="text-[clamp(3rem,7vw,6rem)] font-semibold leading-[0.98] tracking-[-0.04em] lg:col-span-7">
            <span className="block">{h.line1}</span>
            <span className="block">{h.line2}</span>
          </h1>
          <div className="mt-6 lg:col-span-5 lg:mt-0 lg:pb-3">
            <p className="max-w-[46ch] text-pretty text-lg text-muted">{h.sub}</p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Download url={downloadUrl} osName={osName} />
              <a href={REPO_URL} className="py-2.5 underline decoration-line underline-offset-4 hover:decoration-fg">
                {h.source}
              </a>
            </div>
          </div>
        </div>
        <fieldset className="mt-10 flex justify-between sm:mt-14 sm:justify-start sm:gap-6 sm:px-5">
          <legend className="sr-only">{h.pick}</legend>
          {AGENTS.map((a) => (
            <button
              key={a}
              type="button"
              data-agent={a}
              aria-pressed={look === a}
              aria-label={AGENT_NAMES[a]}
              onClick={() => {
                setLook(look === a ? "all" : a);
                setCheer((n) => n + 1);
              }}
              className="hero-pet press"
            >
              <span aria-hidden="true">{AGENT_NAMES[a]}</span>
              <Pet agent={a} cheer={look === a ? cheer : 0} className="h-[66px] w-[78px]" />
            </button>
          ))}
        </fieldset>
        <Clip name="app" label={t.components.clip.app} width={1770} height={1140} />
      </Wrap>
    </section>
  );
}
