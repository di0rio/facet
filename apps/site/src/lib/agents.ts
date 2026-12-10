import { AGENT_NAMES, AGENTS, type Agent } from "@app/lib/agents";

export { AGENT_NAMES, AGENTS, type Agent };

// How Facet runs each agent, from the README's table.
export const COMMANDS: Record<Agent, string> = {
  claude: "claude -p",
  codex: "codex-acp",
  gemini: "agy acp",
  grok: "grok agent stdio",
  cursor: "cursor-agent acp",
  opencode: "opencode acp",
};

// How each CLI talks to Facet and how you sign in to it, from the README's table.
export const PROTOCOL: Record<Agent, string> = {
  claude: "stream-json",
  codex: "ACP",
  gemini: "ACP",
  grok: "ACP",
  cursor: "ACP",
  opencode: "ACP",
};
export const SIGN_IN: Record<Agent, string> = {
  claude: "claude → /login",
  codex: "codex login",
  gemini: "agy acp --login",
  grok: "grok login",
  cursor: "cursor-agent login",
  opencode: "opencode auth login",
};

// Not yet tested end to end in Facet (CLAUDE.md, "Próximo passo"); the landing says so.
export const BETA: ReadonlySet<Agent> = new Set<Agent>(["gemini", "grok", "cursor", "opencode"]);
