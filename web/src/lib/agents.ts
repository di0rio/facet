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

/** What keeps `account` from answering, from the principal account's status: the only one known, so
 * another account never blocks, and neither does a status not read yet. */
export function blockOf(
  st: { installed: boolean; logged_in: boolean } | undefined,
  accounts: { id: string; principal: boolean }[],
  account: string,
): "missing" | "login" | null {
  const picked = accounts.find((a) => a.id === account);
  if (picked ? !picked.principal : account !== "main") return null; // the list may not be here yet
  if (!st) return null;
  if (!st.installed) return "missing";
  return st.logged_in ? null : "login";
}

export const isAgent = (v: unknown): v is Agent => typeof v === "string" && (AGENTS as readonly string[]).includes(v);
