// What the window knows about each agent, shared by every pane: the models and effort levels it
// offers, its accounts, and its plan usage. Only what the agents and CLIs report; "—" until then.
import { createStore } from "zustand/vanilla";
import { AGENT_NAMES, AGENTS, type Agent } from "../lib/agents";
import { invoke, listen, notify } from "../lib/api";
import { LOCALE_TAG, t } from "../lib/i18n";
import { limitAlerts, type Warned } from "../lib/limits";
import { prefs } from "../lib/storage";
import { toast } from "./ui";

export type Option = { value: string; name: string; chip?: string; tip?: string; desc?: string; older?: boolean };
export type Account = { id: string; label: string; principal: boolean; active: boolean };
export type Window = { name: string; used: number; resetsAt?: number; resetsText?: string };
export type Spend = { tokens: number; costUsd: number; days: number };
type Share = { name: string; pct: number };
/** What weighed on the usage, from the transcripts on this computer. */
export type Habits = {
  requests: number;
  sessions: number;
  tips: { pct: number; title: string; detail: string | null }[];
  agents: Share[];
  skills: Share[];
  plugins: Share[];
  mcps: Share[];
};
export type PlanDetails = {
  plan: string | null;
  /** Weekly limits of a single model. */
  models: Window[];
  credits: { used: number; limit: number | null; currency: string } | null;
  day: Habits | null;
  week: Habits | null;
};

type State = {
  models: Record<Agent, Option[]>;
  efforts: Record<Agent, Option[]>;
  /** The effort a new session runs, from `agent_offer`, until a reply says otherwise. */
  offerEffort: Partial<Record<Agent, string>>;
  accounts: Record<Agent, Account[]>;
  /** Plan windows per "agent:account". */
  usage: Record<string, Window[]>;
  usageAt: Record<string, number>;
  spend: Partial<Record<Agent, Spend>>;
  /** The rest of Claude's own report, per "agent:account". */
  details: Record<string, PlanDetails>;
  /** Bumped when a pick in localStorage changes, so everything that reads one redraws. */
  picks: number;
};

const per = <T>(f: (a: Agent) => T) => Object.fromEntries(AGENTS.map((a) => [a, f(a)])) as Record<Agent, T>;

const EFFORT_NAMES: Record<string, string> = {
  low: t.effort.low,
  medium: t.effort.medium,
  high: t.effort.high,
  xhigh: t.effort.xhigh,
  max: "Ultracode",
};
export const effortName = (o: Option) => EFFORT_NAMES[o.value] ?? o.name;

// Claude's choices are the `--model` aliases and `--effort` levels of Claude Code. The other
// agents list their own over ACP once a session exists; the last list is cached so the chip works
// before the first message of a later run.
const CLAUDE_ALIASES: Option[] = [
  { value: "", name: t.common.default },
  { value: "fable", name: "Fable" },
  { value: "opus", name: "Opus" },
  { value: "sonnet", name: "Sonnet" },
  { value: "haiku", name: "Haiku" },
];
const CLAUDE_EFFORTS: Option[] = [
  { value: "", name: t.common.default },
  ...Object.entries(EFFORT_NAMES).map(([value, name]) => ({ value, name })),
];

// Per account: each has its own models.
const catalogKey = (account: string) => `facet.claudeCatalog.${account}`;
export const catalog = createStore<State>(() => ({
  // Claude's catalog as last read, like the other agents' lists: from the bare aliases the model chip
  // changed width on every launch.
  models: per((a) =>
    a === "claude"
      ? claudeOptions(prefs.json<ClaudeCatalog | null>(catalogKey(prefs.get("facet.account.claude") ?? "main"), null))
      : prefs.json<Option[]>(`facet.modelopts.${a}`, []),
  ),
  efforts: per((a) => (a === "claude" ? CLAUDE_EFFORTS : prefs.json<Option[]>(`facet.effortopts.${a}`, []))),
  offerEffort: {},
  accounts: per(() => []),
  usage: {},
  usageAt: {},
  spend: {},
  details: {},
  picks: 0,
}));

export const bumpPicks = () => catalog.setState((s) => ({ picks: s.picks + 1 }));

export const pickedModel = (agent: Agent) => prefs.get(`facet.model.${agent}`) ?? "";
export const pickedEffort = (agent: Agent) => prefs.get(`facet.effort.${agent}`) ?? "";

export function setPick(kind: "model" | "effort", agent: Agent, value: string) {
  prefs.set(`facet.${kind}.${agent}`, value);
  bumpPicks();
}

/** The active account, or the last one seen active before the list arrives: falling back to
 * "main" made every launch read and show the principal account's usage. */
export function activeAccount(agent: Agent) {
  return catalog.getState().accounts[agent].find((a) => a.active)?.id ?? prefs.get(`facet.account.${agent}`) ?? "main";
}

// ---------- Claude's lineup with real names ("Fable 5.2"), from the catalog Claude Code keeps
// locally (src/catalog.rs). Aliases stay the values, so "Opus" keeps following the newest Opus;
// older versions go by full id. Without the catalog the menu keeps the bare aliases.
type ClaudeCatalog = {
  default: string;
  models: { id: string; name: string; description?: string; context?: number; main: boolean }[];
  aliases: [string, string][];
};
function claudeOptions(c: ClaudeCatalog | null): Option[] {
  if (!c?.models || !c.aliases) return CLAUDE_ALIASES; // none, or one saved by another version
  const byId = new Map(c.models.map((m) => [m.id, m]));
  const aliasOf = new Map(c.aliases.map(([alias, id]) => [id, alias]));
  const def = byId.get(c.default);
  return [
    def
      ? { value: "", name: t.app.defaultIs({ name: def.name }), chip: def.name, tip: def.id, desc: def.description }
      : { value: "", name: t.common.default },
    ...c.models
      .filter((m) => m.main)
      .map((m) => ({ value: aliasOf.get(m.id) ?? m.id, name: m.name, tip: m.id, desc: m.description })),
    ...c.models.filter((m) => !m.main).map((m) => ({ value: m.id, name: m.name, older: true, tip: m.id })),
  ];
}

export async function loadClaudeCatalog(account: string) {
  let c: ClaudeCatalog | null = null;
  try {
    c = await invoke<ClaudeCatalog>("claude_catalog", { account });
    if (c) prefs.set(catalogKey(account), JSON.stringify(c));
  } catch {
    /* bare aliases */
  }
  catalog.setState((s) => ({ models: { ...s.models, claude: claudeOptions(c) } }));
}

// An ACP agent's model and effort lists used to arrive only with the first reply, so a new user
// could not pick either before sending. src/acp.rs `offer` reads them from a session opened
// without a prompt. Once per launch, and only for an agent whose lists were never seen: a
// logged-out agent fails quietly and is asked again on the next launch.
const offered = new Set<Agent>();
export async function fetchOffer(agent: Agent, account: string) {
  if (agent === "claude" || offered.has(agent)) return;
  // Cursor used to bake effort into the model id. That cache has no effort list.
  const stale =
    agent === "cursor" &&
    prefs.json<Option[]>("facet.modelopts.cursor", []).some((o) => String(o?.value).includes("["));
  if (!stale && prefs.get(`facet.modelopts.${agent}`) !== null && prefs.get(`facet.effortopts.${agent}`) !== null)
    return;
  offered.add(agent);
  let o: { models: Option[]; efforts: Option[]; effort?: string };
  try {
    o = await invoke("agent_offer", { agent, account });
  } catch {
    return;
  }
  // Saved even when empty: an agent without levels is not asked again.
  prefs.set(`facet.modelopts.${agent}`, JSON.stringify(o.models));
  prefs.set(`facet.effortopts.${agent}`, JSON.stringify(o.efforts));
  // A model saved from the old list keeps its effort suffix; the bare id is the same model.
  if (agent === "cursor") {
    const picked = pickedModel(agent);
    const bare = picked.split("[")[0];
    if (bare && bare !== picked && o.models.some((m) => m.value === bare)) prefs.set("facet.model.cursor", bare);
  }
  catalog.setState((s) => ({
    models: { ...s.models, [agent]: o.models },
    efforts: { ...s.efforts, [agent]: o.efforts },
    offerEffort: { ...s.offerEffort, [agent]: s.offerEffort[agent] ?? o.effort },
  }));
}

/** A model or effort list an agent reported in a turn. */
export function setOptions(kind: "models" | "efforts", agent: Agent, options: Option[]) {
  if (!options.length) return;
  prefs.set(`facet.${kind === "models" ? "modelopts" : "effortopts"}.${agent}`, JSON.stringify(options));
  catalog.setState((s) => ({ [kind]: { ...s[kind], [agent]: options } }) as Partial<State>);
}

// ---------- Accounts (src/accounts.rs): extra logins of an agent, each its own CLI home.
export async function loadAccounts() {
  for (const agent of AGENTS) {
    try {
      // The main account's label comes from Rust in English; the UI names it in its own language.
      const list = (await invoke<Account[]>("accounts_list", { agent })).map((a) =>
        a.principal ? { ...a, label: t.accounts.main } : a,
      );
      // Written per agent, over the state of now: two loads overlap (a login ending while the
      // accounts event reloads), and a whole copy taken before the awaits would undo the newer one.
      catalog.setState((s) => ({ accounts: { ...s.accounts, [agent]: list } }));
      const active = list.find((a) => a.active)?.id;
      if (active) prefs.set(`facet.account.${agent}`, active);
    } catch {
      /* none yet */
    }
    // After Claude's accounts, since the catalog is per account, but not after everyone else's.
    if (agent === "claude") loadClaudeCatalog(activeAccount("claude"));
  }
}

// ---------- Plan usage
// "2026-12-23T16:10:00+00:00" (Claude's report) or "Nov 29, 4:20pm" (its `/usage` text) to unix
// seconds, or undefined for any other text.
function parseResetText(text?: string) {
  if (/^\d{4}-\d\d-\d\dT/.test(text ?? "")) return Math.floor(Date.parse(text as string) / 1000) || undefined;
  const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(text ?? "");
  if (!m) return undefined;
  const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(
    m[1].toLowerCase(),
  );
  if (month < 0) return undefined;
  let hour = Number(m[3]) % 12;
  if (m[5].toLowerCase() === "pm") hour += 12;
  const now = new Date();
  let d = new Date(now.getFullYear(), month, Number(m[2]), hour, Number(m[4] ?? 0));
  if (d.getTime() < now.getTime() - 36e5 * 36)
    d = new Date(now.getFullYear() + 1, month, Number(m[2]), hour, Number(m[4] ?? 0));
  return Math.floor(d.getTime() / 1000);
}
export const normWindows = (ws: Window[] | undefined) =>
  (ws ?? []).map((w) => ({ ...w, resetsAt: w.resetsAt ?? parseResetText(w.resetsText) }));

const key = (agent: Agent, account: string) => `${agent}:${account}`;
export const usageOf = (agent: Agent, account: string) => catalog.getState().usage[key(agent, account)];

export function setUsage(agent: Agent, account: string, windows: Window[]) {
  const k = key(agent, account);
  const at = Date.now();
  catalog.setState((s) => ({ usage: { ...s.usage, [k]: windows }, usageAt: { ...s.usageAt, [k]: at } }));
  // The cache is the principal account's; another account's reading is never stored there.
  if (account === "main") prefs.set(`facet.usage.${agent}`, JSON.stringify({ at, windows }));
  warnLimits(agent, account, windows);
}

// A plan window past 80% or 95% is told once per cycle: a toast, and the system notification
// when Facet is in the background, so the user can switch agent before being cut off mid-task.
function warnLimits(agent: Agent, account: string, windows: Window[]) {
  const saved = prefs.json<Warned>("facet.limitWarned", {});
  const { alerts, warned } = limitAlerts(`${agent}:${account}`, windows, saved, Date.now() / 1000);
  if (JSON.stringify(warned) !== JSON.stringify(saved)) prefs.set("facet.limitWarned", JSON.stringify(warned));
  // Only the highest one: two windows crossing together is one piece of news.
  const top = alerts.sort((a, b) => b.window.used - a.window.used)[0];
  if (!top) return;
  const w = top.window;
  const args = { agent: AGENT_NAMES[agent], pct: String(Math.round(w.used * 100)), window: w.name };
  const text = w.resetsAt
    ? t.app.limitWarnAt({
        ...args,
        time: new Date(w.resetsAt * 1000).toLocaleString(LOCALE_TAG, {
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
        }),
      })
    : t.app.limitWarn(args);
  toast(text);
  if (!document.hasFocus()) notify(AGENT_NAMES[agent], text);
}

// Last result per agent, so the vial has a value right at startup. A window past its reset
// describes a period that is over, so it is never shown; one with no known reset expires after 6h.
for (const agent of AGENTS) {
  const c = prefs.json<{ at: number; windows: Window[] } | null>(`facet.usage.${agent}`, null);
  if (!c) continue;
  const now = Date.now();
  const live = c.windows.filter((w) => (w.resetsAt ? w.resetsAt * 1000 > now : now - c.at < 6 * 36e5));
  if (live.length) {
    const k = key(agent, "main");
    catalog.setState((s) => ({ usage: { ...s.usage, [k]: live }, usageAt: { ...s.usageAt, [k]: c.at } }));
  }
}

// Read on demand by Rust from the CLI itself (no model tokens; see src/usage.rs). At most once per
// 2 minutes per agent and account. Claude also gets live windows from its stream (usage event).
const lastFetch: Record<string, number> = {};
export async function refreshUsage(agent: Agent, account: string, maxAge = 12e4) {
  const k = key(agent, account);
  if (Date.now() - (lastFetch[k] ?? 0) < maxAge) return;
  lastFetch[k] = Date.now();
  try {
    const found = await invoke<{ windows?: Window[]; spend?: Spend; details?: PlanDetails } | null>("plan_usage", {
      agent,
      account,
    });
    if (found?.windows?.length) setUsage(agent, account, normWindows(found.windows));
    const { spend, details } = found ?? {};
    if (spend) catalog.setState((s) => ({ spend: { ...s.spend, [agent]: spend } }));
    if (details)
      catalog.setState((s) => ({
        details: { ...s.details, [k]: { ...details, models: normWindows(details.models) } },
      }));
  } catch {
    /* keep what we had */
  }
}
export const forgetUsageFetch = (agent: Agent, account: string) => {
  lastFetch[key(agent, account)] = 0;
};
export const lastUsageFetch = (agent: Agent, account: string) => lastFetch[key(agent, account)] ?? 0;

export function startCatalog() {
  loadAccounts();
  // Every agent once, so the limit warning also covers the ones not on screen. Each read can start
  // a CLI process, so they are spread out after launch.
  const reads = AGENTS.map((agent, i) => setTimeout(() => refreshUsage(agent, activeAccount(agent)), 4000 + i * 4000));
  const off = listen("accounts", () => loadAccounts());
  // Claude Code updates its list by itself, also from a terminal: a new model shows up without
  // reopening Facet. One small local file, no process and no tokens.
  const focus = () => loadClaudeCatalog(activeAccount("claude"));
  addEventListener("focus", focus);
  return () => {
    removeEventListener("focus", focus);
    reads.forEach(clearTimeout);
    off();
  };
}
