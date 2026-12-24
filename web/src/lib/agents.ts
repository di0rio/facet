export const AGENTS = ["claude", "codex", "gemini", "grok", "cursor", "opencode"] as const;
export type Agent = (typeof AGENTS)[number];

export const AGENT_NAMES: Record<Agent, string> = {
  claude: "Claude",
  codex: "Codex",
  gemini: "Gemini",
  grok: "Grok",
  cursor: "Cursor",
  opencode: "OpenCode",
};

/** Not yet tested end to end with a real login. */
export const BETA: readonly Agent[] = ["gemini", "grok", "cursor"];

export const isAgent = (v: unknown): v is Agent => typeof v === "string" && (AGENTS as readonly string[]).includes(v);
