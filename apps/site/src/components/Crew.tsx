"use client";

import { RotateCcw } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent } from "@/lib/agents";
import { GAP, TITLE } from "@/lib/layout";
import { Pet } from "./Pet";
import { Wrap } from "./Section";

type Task = { agent: Agent; lane: 0 | 1 | 2 | 3 };
const START: Task[] = [
  { agent: "codex", lane: 0 },
  { agent: "cursor", lane: 0 },
  { agent: "grok", lane: 0 },
];
// Claude leads, so it takes no task here.
const HANDS: Agent[] = AGENTS.filter((a) => a !== "claude");

/** A team's board to play with: change who does what, approve, answer the one that asks, get it all back. */
export function Crew() {
  const c = t.components.crew;
  const lanes = [c.lane1, c.lane2, c.lane3, c.lane4];
  const names = [c.task1, c.task2, c.task3];
  const reduced = useReducedMotion();
  const [tasks, setTasks] = useState(START);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const move = (i: number, lane: Task["lane"]) => setTasks((all) => all.map((x, k) => (k === i ? { ...x, lane } : x)));
  const later = (ms: number, i: number, lane: Task["lane"]) => timers.current.push(setTimeout(() => move(i, lane), ms));

  const planned = tasks.every((x) => x.lane === 0);
  const done = tasks.every((x) => x.lane === 3);
  const waits = tasks.findIndex((x) => x.lane === 2);
  const status = planned ? c.waiting : done ? c.review : waits >= 0 ? c.needs : c.working;
  const approve = () => {
    setTasks((all) => all.map((x) => ({ ...x, lane: 1 })));
    later(2200, 1, 3);
    later(3000, 2, 2);
    later(4200, 0, 3);
  };
  const bar = useRef<HTMLButtonElement>(null);
  const allow = (i: number) => {
    // The button pressed goes away with the question; the one in the bar stays, and keeps the keyboard's place.
    bar.current?.focus({ preventScroll: true });
    move(i, 1);
    later(1800, i, 3);
  };

  return (
    <section data-agent="claude" className={GAP}>
      <Wrap>
        <div className="crew-top">
          <div className="crew-words">
            <h2 className={`${TITLE} max-w-[15ch]`}>{c.title}</h2>
            <p className="mt-5 max-w-[56ch] text-pretty text-muted">{c.body}</p>
          </div>
          <Pet
            agent="claude"
            px={6}
            cheer={done ? 1 : 0}
            mode={planned ? "idle" : done ? "reading" : "idle"}
            className="crew-lead h-[132px] w-[156px]"
          />
        </div>
        <div className="crew">
          <div className="crew-bar">
            <p className="crew-goal mr-auto font-medium">{c.goal}</p>
            <p className="crew-status text-sm text-primary" aria-live="polite">
              <span key={status} className="swap">
                {status}
              </span>
            </p>
            {/* One button whatever it says, so the focus stays on it. "Allow" is also up here: on a phone the
                lane that asks can be off the screen. */}
            <button
              ref={bar}
              type="button"
              onClick={(e) => {
                if (planned) return approve();
                if (waits >= 0) return allow(waits);
                // It takes the place of what was just pressed: a double click there must not undo it.
                if (e.detail > 1) return;
                timers.current.forEach(clearTimeout);
                timers.current = [];
                setTasks(START);
              }}
              className={`press crew-go ${planned || waits >= 0 ? "" : "quiet"}`}
            >
              {planned ? (
                c.approve
              ) : waits >= 0 ? (
                c.allow
              ) : (
                <>
                  <RotateCcw className="size-3.5" /> {c.again}
                </>
              )}
            </button>
          </div>
          <div className="crew-lanes">
            {lanes.map((name, lane) => (
              <div
                key={name}
                className="crew-lane"
                style={{ "--lane": lane, "--half": lane % 2, "--tier": lane >> 1 } as CSSProperties}
              >
                {name}{" "}
                <span className="ml-auto text-muted tabular-nums">{tasks.filter((x) => x.lane === lane).length}</span>
              </div>
            ))}
            {tasks.map((x, i) => (
              <motion.div
                key={names[i]}
                layout="position"
                transition={
                  reduced ? { duration: 0 } : { type: "spring", duration: 0.5, bounce: 0.12, delay: i * 0.05 }
                }
                data-agent={x.agent}
                className="crew-card"
                style={
                  {
                    "--lane": x.lane,
                    "--half": x.lane % 2,
                    "--tier": x.lane >> 1,
                    "--row": tasks.slice(0, i).filter((o) => o.lane === x.lane).length,
                  } as CSSProperties
                }
              >
                <button
                  type="button"
                  disabled={!planned}
                  aria-label={c.swap({ task: names[i], agent: AGENT_NAMES[x.agent] })}
                  onClick={() =>
                    setTasks((all) =>
                      all.map((o, k) =>
                        k === i ? { ...o, agent: HANDS[(HANDS.indexOf(o.agent) + 1) % HANDS.length] } : o,
                      ),
                    )
                  }
                  className="crew-pet press"
                >
                  <Pet
                    agent={x.agent}
                    mode={x.lane === 1 ? "working" : "idle"}
                    cheer={x.lane === 3 ? 1 : 0}
                    className="crew-body h-[66px] w-[78px]"
                  />
                </button>
                <div className="crew-task">
                  <p className="font-medium">{names[i]}</p>
                  {x.lane === 2 ? (
                    <p className="flex items-center gap-2">
                      <code className="truncate font-mono text-xs text-muted">{c.write}</code>
                      <button type="button" onClick={() => allow(i)} className="press crew-allow">
                        {c.allow}
                      </button>
                    </p>
                  ) : (
                    <p className="text-sm text-primary">{AGENT_NAMES[x.agent]}</p>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        </div>
        <p className="mt-4 text-sm text-muted">{c.example}</p>
      </Wrap>
    </section>
  );
}
