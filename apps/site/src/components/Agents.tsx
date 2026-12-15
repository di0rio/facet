"use client";

import { useInView, useReducedMotion } from "motion/react";
import Image, { type StaticImageData } from "next/image";
import { useEffect, useRef, useState } from "react";
import claude from "@/assets/screens/claude.webp";
import codex from "@/assets/screens/codex.webp";
import cursor from "@/assets/screens/cursor.webp";
import gemini from "@/assets/screens/gemini.webp";
import grok from "@/assets/screens/grok.webp";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent, BETA, COMMANDS, PROTOCOL } from "@/lib/agents";
import { Lead, Section, SplitHead, TurnHead, Wrap } from "./Section";

// How often the next agent's CLI starts in the feed, and how many lines it keeps.
const BEAT = 3200;
const SHOWN = 5;
// Real captures of the app's home on each agent, at 2x. OpenCode has none: on the capture machine it
// isn't installed, and its screen says so; the feed keeps the previous screen up for it.
const SHOTS: Partial<Record<Agent, StaticImageData>> = { claude, codex, gemini, grok, cursor };

/**
 * Real screens of the app laid back in perspective (Linear's move, as the oss-board landing does),
 * beside a feed of the CLIs it starts, newest on top; the screen takes the newest agent's colours.
 * Every line is real: each agent's command and protocol; every screen is a capture of the app.
 */
export function Agents() {
  const a = t.components.agents;
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { amount: 0.3 });
  const reduced = useReducedMotion();
  // `log` is the order agents came up in, newest last; it opens on a full cycle ending at Claude.
  const [log, setLog] = useState<Agent[]>(() => [...AGENTS.slice(1), AGENTS[0]]);

  useEffect(() => {
    if (!seen || reduced) return;
    const id = setInterval(
      () => setLog((l) => [...l, AGENTS[(AGENTS.indexOf(l[l.length - 1]) + 1) % AGENTS.length]].slice(-24)),
      BEAT,
    );
    return () => clearInterval(id);
  }, [seen, reduced]);

  // The screen follows the feed: the newest agent that has a capture.
  const shot = log.findLast((x) => SHOTS[x]) ?? "claude";

  // Newest first; a line is keyed by when it came up, so only the new one animates in.
  const start = log.length - 1;
  const rows = log
    .slice(-SHOWN)
    .reverse()
    .map((x, k) => ({ x, at: start - k }));

  return (
    <Section id="agents" className="overflow-x-clip">
      <Wrap>
        <TurnHead step="agents" />
        <SplitHead title={a.title}>
          <Lead>{a.sub}</Lead>
        </SplitHead>
      </Wrap>
      <Wrap className="mt-14 sm:mt-20">
        <div ref={ref} className="grid items-center gap-12 xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-14">
          {/* Laid back as an image, not live HTML: a tilted picture stays sharp, where tilted text
              blurs. The mask sits on the untransformed parent. The tilted layer has a few transparent
              pixels around the frame: Chrome only smooths a 3D layer's edge where it fades into
              transparency, so without them the frame's own edge would be the jagged layer edge. */}
          <div className="[mask-image:linear-gradient(to_bottom,#000_60%,transparent)] [perspective:2200px] xl:-ml-20">
            <div className="origin-[30%_50%] p-1 [transform:rotateX(14deg)_rotateY(-12deg)_rotateZ(2deg)]">
              <div className="relative aspect-[980/760] overflow-hidden rounded-[14px] border border-white/10 shadow-[0_40px_80px_-30px_rgba(0,0,0,.9)]">
                {Object.entries(SHOTS).map(([x, src]) => (
                  <Image
                    key={x}
                    src={src}
                    alt={a.shotAlt({ name: AGENT_NAMES[x as Agent] })}
                    sizes="(min-width: 1280px) 1200px, 120vw"
                    quality={95}
                    placeholder="blur"
                    // The frame crops the empty sidebar off the left, so the screen's own text reads larger;
                    // the outgoing screen waits under the incoming one, so the swap never dips to black.
                    className={`absolute top-0 right-0 h-full w-auto max-w-none transition-opacity duration-700 ${x === shot ? "z-10 opacity-100" : "opacity-0 delay-700"}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <aside aria-label={a.feed} className="border-t border-line">
            <header className="flex h-11 items-center justify-between text-[13px] font-medium">
              <span className="flex items-center gap-2">
                <span className="relative flex size-2">
                  <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/60" />
                  <span className="relative size-2 rounded-full bg-emerald-400" />
                </span>
                {a.feed}
              </span>
              <span className="font-mono text-[11px] font-normal text-fg-3">{AGENTS.length} CLIs</span>
            </header>
            {/* Rows are placed by transform: a new line glides the others down without moving the layout. */}
            <ol className="relative h-60 overflow-hidden">
              {rows.map(({ x, at }, k) => (
                <li
                  key={at}
                  data-agent={x}
                  style={{ transform: `translateY(${k * 48}px)` }}
                  className="absolute inset-x-0 top-0 transition-transform duration-[350ms] ease-[var(--ease)]"
                >
                  <div
                    className={`feed-in grid h-12 grid-cols-[auto_1fr_auto] items-center gap-3 border-t border-line text-[13px] transition-colors duration-500 ${k === 0 ? "text-fg" : "text-fg-3"}`}
                  >
                    <span className="size-2 rounded-full bg-primary" />
                    <span className="min-w-0 truncate">
                      <b className="font-medium">{AGENT_NAMES[x]}</b>{" "}
                      <code className="font-mono text-[12px] text-fg-3">{COMMANDS[x]}</code>
                      {BETA.has(x) && (
                        <span className="ml-1.5 text-[10px] uppercase tracking-[0.12em] text-primary">{a.beta}</span>
                      )}
                    </span>
                    <span className="font-mono text-[11px] text-fg-3">{PROTOCOL[x]}</span>
                  </div>
                </li>
              ))}
            </ol>
            <p className="border-t border-line pt-4 text-[12.5px] leading-relaxed text-fg-3">{a.betaNote}</p>
          </aside>
        </div>
      </Wrap>
    </Section>
  );
}
