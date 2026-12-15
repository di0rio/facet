"use client";

import { useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent, BETA, COMMANDS, SIGN_IN } from "@/lib/agents";
import { AgentLogo } from "./AgentLogo";
import { Pet } from "./Pet";
import { Head, Section } from "./Section";

/** The six agents set large. Pointing at one lights it up and brings its pet out. */
export function Agents() {
  const a = t.components.agents;
  const [on, setOn] = useState<Agent>("gemini");
  return (
    <Section agent="gemini" pet={false}>
      <Head title={a.title} rest={a.rest}>
        {a.sub}
      </Head>
      <ul className="mt-12 sm:mt-16">
        {AGENTS.map((x) => (
          <li
            key={x}
            data-agent={x}
            onPointerEnter={() => setOn(x)}
            className="relative grid items-center gap-x-6 gap-y-1 border-t border-line py-5 md:grid-cols-12"
          >
            <span
              className={`flex items-center gap-4 text-3xl font-semibold tracking-[-0.03em] transition-colors duration-200 sm:text-5xl md:col-span-6 ${on === x ? "" : "text-muted"}`}
            >
              <AgentLogo id={x} className={`size-[0.75em] shrink-0 ${on === x ? "text-primary" : ""}`} />
              {AGENT_NAMES[x]}
              {BETA.has(x) && <span className="text-sm font-normal tracking-normal text-muted">{a.beta}</span>}
            </span>
            <code className="font-mono text-sm md:col-span-3">
              <span className="sr-only">{a.command} </span>
              {COMMANDS[x]}
            </code>
            <code className="font-mono text-sm text-muted md:col-span-3">
              <span className="sr-only">{a.signIn} </span>
              {SIGN_IN[x]}
            </code>
            {on === x && <Pet agent={x} className="pop absolute right-0 bottom-0 h-[66px] w-[78px]" />}
          </li>
        ))}
      </ul>
      <p className="border-t border-line pt-5 text-sm text-muted">{a.betaNote}</p>
    </Section>
  );
}
