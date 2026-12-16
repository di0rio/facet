"use client";

import { type MotionStyle, motion, useReducedMotion, useSpring } from "motion/react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent, BETA, COMMANDS, SIGN_IN } from "@/lib/agents";
import { GAP } from "@/lib/layout";
import { AgentLogo } from "./AgentLogo";
import { Pet } from "./Pet";
import { Opening, Wrap } from "./Section";

/** Six strips across the page, one per agent in its own colours. The one pointed at opens up and gets to work. */
export function Agents() {
  const a = t.components.agents;
  const [on, setOn] = useState<Agent>("claude");
  // Tabbing through the strips opens them at once: only the pointer gets the spring.
  const keyed = useRef(false);
  const pick = (x: Agent, byKey: boolean) => {
    keyed.current = byKey;
    setOn(x);
  };
  return (
    <section className={GAP}>
      <Wrap>
        <Opening title={a.title}>{a.sub}</Opening>
      </Wrap>
      <div className="strips mt-10 sm:mt-16">
        {AGENTS.map((x) => (
          <Strip key={x} agent={x} on={on === x} keyed={keyed} onPick={(byKey) => pick(x, byKey)} />
        ))}
      </div>
    </section>
  );
}

function Strip({
  agent,
  on,
  keyed,
  onPick,
}: {
  agent: Agent;
  on: boolean;
  keyed: RefObject<boolean>;
  onPick: (byKey: boolean) => void;
}) {
  const a = t.components.agents;
  const reduced = useReducedMotion();
  // One spring opens the strip, grows the pet and brings the name in, so they can't drift apart. It
  // keeps its speed when the pointer moves on halfway, and turns round without a jolt.
  const open = useSpring(on ? 1 : 0, { duration: 500, bounce: 0 });
  useEffect(() => {
    if (reduced || keyed.current) open.jump(on ? 1 : 0);
    else open.set(on ? 1 : 0);
  }, [on, open, reduced, keyed]);
  return (
    <motion.button
      type="button"
      data-agent={agent}
      aria-expanded={on}
      style={{ "--open": open } as MotionStyle}
      onPointerEnter={(e) => e.pointerType === "mouse" && onPick(false)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && onPick(true)}
      onClick={() => onPick(false)}
      className="strip bg-bg text-fg"
    >
      <span className="strip-name">
        <AgentLogo id={agent} className="size-7 shrink-0 text-primary sm:size-8" />
        <span className="strip-word">{AGENT_NAMES[agent]}</span>
      </span>
      <span className="strip-facts">
        <span className="text-muted">{a.command}</span>
        <code className="font-mono">{COMMANDS[agent]}</code>
        <span className="text-muted">{a.signIn}</span>
        <code className="font-mono">{SIGN_IN[agent]}</code>
        {BETA.has(agent) && <span className="col-span-2 mt-2 text-muted">{a.beta}</span>}
      </span>
      <span className="strip-pet">
        <Pet agent={agent} px={5} mode={on ? "working" : "idle"} className="h-[110px] w-[130px]" />
      </span>
    </motion.button>
  );
}
