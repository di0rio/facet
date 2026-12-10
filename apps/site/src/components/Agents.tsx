import { t } from "@/i18n/generated";
import { type Agent, BETA } from "@/lib/agents";
import { AgentTile, type TileSize } from "./AgentTile";
import { Reveal } from "./Reveal";
import { Section, SectionHead } from "./Section";

const LAYOUT: { id: Agent; size: TileSize; area: string }[] = [
  { id: "claude", size: "big", area: "sm:col-span-2 lg:col-span-2 lg:row-span-2" },
  { id: "codex", size: "wide", area: "sm:col-span-2 lg:col-span-2" },
  { id: "gemini", size: "small", area: "" },
  { id: "grok", size: "tall", area: "lg:row-span-2" },
  { id: "cursor", size: "small", area: "" },
  { id: "opencode", size: "wide", area: "sm:col-span-2 lg:col-span-2" },
];

/** One tile per agent, each carrying its own data-agent so it shows that agent's colours. */
export function Agents() {
  const a = t.components.agents;
  return (
    <Section id="agents">
      <SectionHead kicker={a.kicker} title={a.title} sub={a.sub} />
      {/* A bento of mixed sizes: the two tested agents get the big tiles, the beta ones fill around them. */}
      <div className="mx-auto mt-16 grid max-w-6xl grid-cols-1 gap-3 sm:grid-cols-2 lg:auto-rows-[232px] lg:grid-cols-4">
        {LAYOUT.map(({ id, size, area }, i) => (
          <Reveal key={id} delay={i * 70} className={`h-full ${area}`}>
            <AgentTile id={id} size={size} beta={BETA.has(id) ? a.beta : null} className="h-full" />
          </Reveal>
        ))}
      </div>
      <Reveal className="mt-6 text-center text-sm text-fg-3">
        <p>{a.betaNote}</p>
      </Reveal>
    </Section>
  );
}
