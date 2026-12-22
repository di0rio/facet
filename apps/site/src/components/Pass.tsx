"use client";

import { Check, FileText, Folder, GripHorizontal } from "lucide-react";
import { animate, motion, type PanInfo, useMotionValue, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent } from "@/lib/agents";
import { TITLE } from "@/lib/layout";
import { AgentLogo } from "./AgentLogo";
import { Pet } from "./Pet";
import { Wrap } from "./Section";

// A finger scrolling the page may start on the chat, and a click may slip a little: neither passes it on.
const meant = ({ offset }: PanInfo) => Math.abs(offset.x) > 24 && Math.abs(offset.x) > Math.abs(offset.y);

/** Drag a chat from one agent to another: whoever holds it paints the whole section in its colour. */
export function Pass() {
  const c = t.components.pass;
  const reduced = useReducedMotion();
  const [who, setWho] = useState<{ now: Agent; from: Agent | null }>({ now: "claude", from: null });
  const [over, setOver] = useState<Agent | null>(null);
  const [cheer, setCheer] = useState(0);
  const line = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);

  // The chat rests over whoever holds it, without leaving the row at the ends.
  const rest = useCallback((agent: Agent) => {
    const row = line.current?.getBoundingClientRect();
    const w = card.current?.offsetWidth ?? 0;
    if (!row) return 0;
    const middle = ((AGENTS.indexOf(agent) + 0.5) / AGENTS.length) * row.width;
    return Math.min(row.width - w, Math.max(0, middle - w / 2));
  }, []);
  // Only a new size puts it back in place: watching the holder too, it cut the spring short on every pass.
  const holder = useRef(who.now);
  useEffect(() => {
    if (!line.current) return;
    const ro = new ResizeObserver(() => x.jump(rest(holder.current)));
    ro.observe(line.current);
    return () => ro.disconnect();
  }, [x, rest]);

  const give = (to: Agent, { velocity = 0, still = false } = {}) => {
    holder.current = to;
    setOver(null);
    if (to !== who.now) {
      setWho({ now: to, from: who.now });
      setCheer((n) => n + 1);
    }
    if (reduced || still) x.jump(rest(to));
    else animate(x, rest(to), { type: "spring", duration: 0.5, bounce: 0.2, velocity });
  };
  const under = (clientX: number) => {
    const row = line.current?.getBoundingClientRect();
    if (!row) return who.now;
    const i = Math.floor(((clientX - row.left) / row.width) * AGENTS.length);
    return AGENTS[Math.min(AGENTS.length - 1, Math.max(0, i))];
  };

  return (
    <section data-agent={who.now} className="ground pass mt-28 sm:mt-44">
      <Wrap className="flex h-full flex-col">
        <div className="grid gap-x-8 gap-y-4 pt-16 sm:pt-24 lg:grid-cols-12 lg:items-end">
          <h2 className={`${TITLE} lg:col-span-7`}>{c.title}</h2>
          <p className="max-w-[46ch] text-pretty text-muted lg:col-span-5 lg:pb-1.5">{c.body}</p>
        </div>
        <div ref={line} className="mt-12 sm:mt-20">
          <motion.div
            ref={card}
            drag="x"
            dragConstraints={line}
            dragElastic={0.06}
            dragMomentum={false}
            style={{ x }}
            whileDrag={{ rotate: -1.5, scale: 1.02 }}
            onDrag={(_, i) => setOver(meant(i) ? under(i.point.x - scrollX) : null)}
            // Thrown, it goes to whoever it was heading for, at the speed it left the hand.
            onDragEnd={(_, i) =>
              give(meant(i) ? under(i.point.x - scrollX + i.velocity.x * 0.15) : who.now, { velocity: i.velocity.x })
            }
            className="pass-chat"
          >
            <p className="flex items-center gap-2 text-sm font-medium">
              <AgentLogo id={who.now} className="size-4 text-primary" />
              {AGENT_NAMES[who.now]}
              <GripHorizontal aria-hidden="true" className="ml-auto size-4 text-muted" />
            </p>
            <p className="pass-ask">{c.ask}</p>
            <p className="flex items-center gap-2 font-mono text-xs text-muted">
              <FileText className="size-3.5" /> Read src/parse.ts <Check className="size-3" />
            </p>
            <p className="mt-3 flex items-center gap-2 text-sm text-muted" aria-live="polite">
              <Folder className="size-3.5 shrink-0" />
              <span key={who.now} className="swap">
                {who.from ? c.from({ agent: AGENT_NAMES[who.from] }) : c.folder}
              </span>
            </p>
          </motion.div>
          <div className="mt-8 grid grid-cols-6 sm:mt-12">
            {AGENTS.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={who.now === a}
                aria-label={c.go({ agent: AGENT_NAMES[a] })}
                data-over={over === a || undefined}
                // From the keyboard (no pointer, so no click count) it is just there.
                onClick={(e) => give(a, { still: e.detail === 0 })}
                className="pass-pet press"
              >
                <span aria-hidden="true">{AGENT_NAMES[a]}</span>
                <Pet
                  agent={a}
                  px={5}
                  cheer={who.now === a ? cheer : 0}
                  mode={who.now === a ? "working" : "idle"}
                  className="pass-body h-[110px] w-[130px]"
                />
              </button>
            ))}
          </div>
        </div>
      </Wrap>
      <p className="pass-floor">{c.hint}</p>
    </section>
  );
}
