"use client";

import { ArrowUp } from "lucide-react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, type Agent, COMMANDS, PROTOCOL, SIGN_IN } from "@/lib/agents";
import { AgentLogo } from "./AgentLogo";
import { Pet } from "./Pet";

const SPRING = { stiffness: 220, damping: 20, mass: 0.5 };

// A command or sign-in line as a terminal-style chip, the same on every tile.
const CHIP = "rounded-md border border-line bg-black/25 px-2 py-0.5 font-mono text-fg-2";

export type TileSize = "big" | "wide" | "tall" | "small";

// Integer CSS pixels per sprite cell: the pet is drawn at real size, because CSS-scaling a canvas
// that carries a drop-shadow filter rasterizes at 1x and upscales it soft.
const PET_PX: Record<TileSize, number> = { big: 6, tall: 4, wide: 3, small: 3 };

// Watermarks use a one-colour glyph (Claude's and Gemini's own are coloured) so every tile gets the same treatment.
const MONO = new Set(["claude", "gemini"]);

/**
 * A bento tile in its agent's colours: what runs and how you sign in, and the agent's pet sitting
 * on a small composer, the way it sits on the app's. Tilts toward the pointer; the pet hops on arrival.
 */
export function AgentTile({
  id,
  beta,
  size,
  className = "",
}: {
  id: Agent;
  beta: string | null;
  size: TileSize;
  className?: string;
}) {
  const a = t.components.agents;
  const reduced = useReducedMotion();
  const rx = useSpring(useMotionValue(0), SPRING);
  const ry = useSpring(useMotionValue(0), SPRING);
  const [cheer, setCheer] = useState(0);
  const big = size === "big";
  const roomy = size !== "small";
  const tall = size === "tall";
  return (
    <div className={`[perspective:1100px] ${className}`}>
      <motion.div
        data-agent={id}
        style={reduced ? undefined : { rotateX: rx, rotateY: ry }}
        onPointerEnter={(e) => e.pointerType === "mouse" && setCheer((c) => c + 1)}
        onPointerMove={(e) => {
          if (reduced || e.pointerType !== "mouse") return;
          const r = e.currentTarget.getBoundingClientRect();
          ry.set(((e.clientX - r.left) / r.width - 0.5) * (big ? 5 : 8));
          rx.set(-((e.clientY - r.top) / r.height - 0.5) * (big ? 5 : 8));
        }}
        onPointerLeave={() => {
          rx.set(0);
          ry.set(0);
        }}
        className="spot rim group relative flex h-full min-h-56 flex-col overflow-hidden rounded-[24px] border border-line bg-bg p-5 sm:p-6"
      >
        {/* The agent's own light: a tight pool from the corner plus a hairline of top light, so the tile reads as lit, not tinted. */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_55%_at_100%_100%,color-mix(in_srgb,var(--rim-1)_16%,transparent),transparent_70%)] opacity-90 transition-opacity duration-500 group-hover:opacity-100" />
        <div className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]" />
        {/* The logo as a faint watermark, masked so it dissolves into the tile instead of ending in an edge. */}
        <div
          className={`pointer-events-none absolute -top-8 -right-8 text-fg opacity-[0.06] [mask-image:radial-gradient(closest-side,#000_30%,transparent)] transition-opacity duration-700 group-hover:opacity-[0.09] ${big ? "size-96" : "size-52"}`}
        >
          <AgentLogo id={MONO.has(id) ? `${id}-mono` : id} className="size-full" />
        </div>

        <div className="relative flex items-center justify-between gap-3">
          <p
            className={`flex items-center gap-2.5 font-serif leading-none tracking-[-0.01em] text-fg ${big ? "text-5xl" : "text-[32px]"}`}
          >
            <AgentLogo id={id} className={big ? "size-8" : "size-6"} />
            {AGENT_NAMES[id]}
          </p>
          {beta && (
            <span className="shrink-0 rounded-full border border-[color-mix(in_srgb,var(--primary)_40%,transparent)] px-2 py-0.5 text-[10.5px] leading-4 font-medium uppercase tracking-[0.12em] text-primary">
              {beta}
            </span>
          )}
        </div>

        <dl
          className={`relative grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-2.5 text-[12.5px] ${big ? "mt-6" : "mt-4"}`}
        >
          <dt className="text-fg-3">{a.runs}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <code className={CHIP}>{COMMANDS[id]}</code>
            {roomy && <span className="text-fg-3">{PROTOCOL[id]}</span>}
          </dd>
          {roomy && (
            <>
              <dt className="text-fg-3">{a.signIn}</dt>
              <dd>
                <code className={CHIP}>{SIGN_IN[id]}</code>
              </dd>
            </>
          )}
        </dl>

        {/* A small composer at the bottom, rim-lit in the agent's colours, with the pet sitting on it. */}
        <div className={`relative mt-auto ${big ? "pt-48" : tall ? "pt-28" : "pt-16"}`}>
          <div
            className={`rim relative flex items-center gap-2 rounded-2xl border border-line bg-[color-mix(in_srgb,var(--card)_80%,transparent)] pr-1.5 pl-3.5 text-fg-3 backdrop-blur-md ${big ? "h-14 text-[14px]" : "h-10 text-[12.5px]"}`}
          >
            <Pet
              agent={id}
              cheer={cheer}
              px={PET_PX[size]}
              className={`absolute bottom-[calc(100%-1px)] ${big ? "right-16" : "right-12"}`}
            />
            <AgentLogo id={id} className={`shrink-0 ${big ? "size-4" : "size-3.5"}`} />
            <span className="truncate">{t.components.mock.ask}</span>
            <span
              className={`ml-auto grid shrink-0 place-items-center rounded-full bg-[#e3e3e3] text-[#131314] ${big ? "size-9" : "size-7"}`}
            >
              <ArrowUp className={big ? "size-4" : "size-3.5"} />
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
