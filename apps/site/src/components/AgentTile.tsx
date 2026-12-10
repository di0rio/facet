"use client";

import { ArrowUp } from "lucide-react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { useState } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, type Agent, COMMANDS, PROTOCOL, SIGN_IN } from "@/lib/agents";
import { AgentLogo } from "./AgentLogo";
import { Pet } from "./Pet";

const SPRING = { stiffness: 220, damping: 20, mass: 0.5 };

export type TileSize = "big" | "wide" | "tall" | "small";

// The big tiles have room for a bigger pet; the canvas is pixel art, so it scales crisp.
const PET_SCALE: Record<TileSize, string> = { big: "lg:scale-[2]", tall: "lg:scale-[1.5]", wide: "", small: "" };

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
        {/* The agent's own light, and its logo as a faint watermark that fills the empty middle. */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(110%_80%_at_100%_100%,color-mix(in_srgb,var(--rim-1)_30%,transparent),transparent_60%)] opacity-80 transition-opacity duration-500 group-hover:opacity-100" />
        <AgentLogo
          id={id}
          className={`pointer-events-none absolute -top-6 -right-6 opacity-[0.07] grayscale transition-[opacity,rotate] duration-700 ease-[var(--ease)] group-hover:rotate-12 group-hover:opacity-[0.12] ${big ? "size-80" : "size-44"}`}
        />

        <div className="relative flex items-start justify-between gap-3">
          <p
            className={`flex items-center gap-2.5 font-serif leading-none text-fg ${big ? "text-5xl lg:text-6xl" : "text-[34px]"}`}
          >
            <AgentLogo id={id} className={big ? "size-9" : "size-6"} />
            {AGENT_NAMES[id]}
          </p>
          {beta && (
            <span className="shrink-0 rounded-full border border-[color-mix(in_srgb,var(--primary)_40%,transparent)] px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-[0.12em] text-primary">
              {beta}
            </span>
          )}
        </div>

        <dl className="relative mt-4 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-fg-3">{a.runs}</dt>
          <dd className="truncate">
            <code className="font-mono text-fg-2">{COMMANDS[id]}</code>
            <span className="text-fg-3"> · {PROTOCOL[id]}</span>
          </dd>
          {roomy && (
            <>
              <dt className="text-fg-3">{a.signIn}</dt>
              <dd className="truncate">
                <code className="font-mono text-fg-2">{SIGN_IN[id]}</code>
              </dd>
            </>
          )}
        </dl>

        {/* A small composer at the bottom, rim-lit in the agent's colours, with the pet sitting on it. */}
        <div className="relative mt-auto pt-16">
          <div className="rim relative flex h-10 items-center gap-2 rounded-2xl border border-line bg-[color-mix(in_srgb,var(--card)_80%,transparent)] pr-1.5 pl-3.5 text-[12.5px] text-fg-3 backdrop-blur-md">
            <Pet
              agent={id}
              cheer={cheer}
              className={`absolute right-12 bottom-[calc(100%-1px)] origin-bottom-right ${PET_SCALE[size]}`}
            />
            <AgentLogo id={id} className="size-3.5 shrink-0" />
            <span className="truncate">{t.components.mock.ask}</span>
            <span className="ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-[#e3e3e3] text-[#131314]">
              <ArrowUp className="size-3.5" />
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
