// The agent switch's options, the same over a new chat and over a new bot.
import { AGENT_NAMES, AGENTS } from "../../lib/agents";
import type { useAgentStates } from "../../state/agents";
import { Icon } from "../Icon";
import type { SegItem } from "./Seg";

export const agentItems = (states: ReturnType<typeof useAgentStates>): SegItem[] =>
  AGENTS.map((a) => ({
    value: a,
    // Only the one picked shows its name.
    name: AGENT_NAMES[a],
    tip: AGENT_NAMES[a],
    status: states[a] === "login" || states[a] === "missing" ? states[a] : "",
    label: (
      <>
        <Icon id={`g-${a}`} className="glyph" />
        <span className="lbl">{AGENT_NAMES[a]}</span>
        <i className="dot" aria-hidden="true" />
      </>
    ),
  }));
