"use client";

import {
  ArrowUp,
  Bookmark,
  Code,
  MessageCircle,
  Minus,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Square,
  SquarePen,
  X,
} from "lucide-react";
import { motion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, type Agent } from "@/lib/agents";
import { AgentLogo } from "./AgentLogo";
import { GlyphField } from "./GlyphField";
import { Pet } from "./Pet";

type Props = {
  agent: Agent;
  onPick: (a: Agent) => void;
  onHover?: (on: boolean) => void;
};

/**
 * The app's home screen, drawn in HTML with the app's own glyph field and pet. It starts tilted
 * back and straightens as the page scrolls. No usage numbers or chats: a mock must not invent data.
 */
export function FacetWindow({ agent, onPick, onHover }: Props) {
  const m = t.components.mock;
  const frame = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: frame, offset: ["start 0.95", "start 0.12"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [26, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [40, 0]);

  return (
    <div
      ref={frame}
      className="rise-in mx-auto mt-14 max-w-[1180px] [perspective:1400px]"
      style={{ "--d": "1250ms" } as React.CSSProperties}
    >
      <motion.div
        style={{ rotateX, scale, y, transformOrigin: "50% 0%" }}
        className="device relative overflow-hidden rounded-[18px] border border-white/10 bg-bg shadow-[0_40px_120px_-30px_rgba(0,0,0,.85),0_0_140px_-40px_var(--primary)]"
        onPointerEnter={() => onHover?.(true)}
        onPointerLeave={() => onHover?.(false)}
      >
        {/* Title bar */}
        <div className="flex h-10 items-center gap-1 border-b border-line bg-[color-mix(in_srgb,var(--card)_50%,var(--bg))] pl-2 text-fg-3">
          <PanelLeft className="m-1.5 size-4" />
          <Search className="m-1.5 size-4" />
          <span className="ml-2 text-[13px] text-fg-2">{m.newChat}</span>
          <span className="ml-auto flex">
            <Minus className="m-3 size-3.5" />
            <Square className="m-3 size-3.5" />
            <X className="m-3 size-3.5" />
          </span>
        </div>
        <div className="grid h-[min(640px,62vw)] min-h-[420px] grid-cols-1 md:grid-cols-[220px_1fr]">
          {/* Sidebar */}
          <aside className="hidden flex-col justify-between border-r border-line bg-[color-mix(in_srgb,var(--bg)_70%,black)] p-2.5 text-[14px] md:flex">
            <span className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-fg-2">
              <SquarePen className="size-4" /> {m.newChat}
            </span>
            <span className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-fg-2">
              <Settings className="size-4" /> {m.settings}
            </span>
          </aside>
          {/* Main pane: the glyph field fills it, as on the app's home */}
          <div className="relative flex min-w-0 flex-col items-center justify-end overflow-hidden px-4 pb-5 sm:px-8 sm:pb-7">
            <GlyphField />
            <div className="relative z-[1] mb-auto pt-[12%] text-center">
              <p className="font-serif text-xl italic text-fg-2">{m.hello}</p>
              <p className="font-serif text-4xl leading-tight sm:text-5xl">{m.help}</p>
            </div>
            <Composer agent={agent} onPick={onPick} />
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function Composer({ agent, onPick }: { agent: Agent; onPick: (a: Agent) => void }) {
  const m = t.components.mock;
  const el = useRef<HTMLDivElement>(null);
  // The rim's light follows the pointer, like the app's composer.
  const move = (e: React.PointerEvent) => {
    const r = el.current?.getBoundingClientRect();
    if (!r || !el.current) return;
    el.current.style.setProperty("--rim-x", `${((e.clientX - r.left) / r.width) * 100}%`);
    el.current.style.setProperty("--rim-y", `${((e.clientY - r.top) / r.height) * 100}%`);
  };
  return (
    <div
      ref={el}
      onPointerMove={move}
      className="rim relative z-[1] w-full max-w-[780px] rounded-[22px] border border-line bg-[color-mix(in_srgb,color-mix(in_srgb,var(--card),var(--fg)_3.5%)_88%,transparent)] px-1.5 pt-2 pb-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.075),0_14px_40px_rgba(0,0,0,.34)] backdrop-blur-[24px] backdrop-saturate-[1.35]"
    >
      <Pet agent={agent} className="absolute right-14 bottom-[calc(100%-1px)] z-[2]" />
      <p className="px-3 pt-1 pb-6 text-left text-[15px] text-fg-3">{m.ask}</p>
      <div className="flex items-center gap-1.5">
        <span className="hidden size-8 place-items-center text-fg-3 sm:grid">
          <Plus className="size-4" />
        </span>
        <span className="hidden size-8 place-items-center text-fg-3 sm:grid">
          <Bookmark className="size-4" />
        </span>
        {/* The app's segmented bar: pill buttons with each agent's logo and a thumb that glides. */}
        <div className="flex min-w-0 gap-0.5 overflow-x-auto rounded-full bg-[color-mix(in_srgb,var(--fg)_4.3%,transparent)] p-[3px] [scrollbar-width:none]">
          {AGENTS.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={a === agent}
              aria-label={t.components.hero.pick({ name: AGENT_NAMES[a] })}
              onClick={() => onPick(a)}
              className="group relative inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-[11px] text-[11.5px] font-medium text-fg-3 transition-[color,transform] duration-150 ease-out hover:text-fg-2 active:scale-[.97] aria-pressed:text-fg"
            >
              {a === agent && (
                <motion.span
                  layoutId="agent-thumb"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 -z-[0] rounded-full bg-[color-mix(in_srgb,var(--fg)_11%,transparent)] shadow-[inset_0_1px_0_color-mix(in_srgb,var(--fg)_8%,transparent)]"
                />
              )}
              <AgentLogo
                id={a}
                className="relative size-[13px] opacity-55 transition-opacity group-hover:opacity-100 group-aria-pressed:opacity-100"
              />
              <span className="relative">{AGENT_NAMES[a]}</span>
            </button>
          ))}
        </div>
        <div className="ml-1 hidden gap-0.5 rounded-full bg-[color-mix(in_srgb,var(--fg)_4.3%,transparent)] p-[3px] lg:flex">
          <span
            title={m.chat}
            className="grid h-7 w-8 place-items-center rounded-full bg-[color-mix(in_srgb,var(--fg)_11%,transparent)] text-fg"
          >
            <MessageCircle className="size-[13px]" />
          </span>
          <span title={m.code} className="grid h-7 w-8 place-items-center rounded-full text-fg-3">
            <Code className="size-[13px]" />
          </span>
        </div>
        <span className="ml-auto grid size-8 shrink-0 place-items-center rounded-full bg-[#e3e3e3] text-[#131314]">
          <ArrowUp className="size-4" />
        </span>
      </div>
    </div>
  );
}
