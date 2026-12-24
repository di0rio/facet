// Agent setup: install/login status and the official login flows. src/agents.rs does the work;
// the UI never sees a credential, only "installed", "logged in" and the CLI's own output lines.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { AGENTS, type Agent } from "../lib/agents";
import { invoke, listen } from "../lib/api";
import { backendError } from "../lib/errors";
import { t } from "../lib/i18n";
import { catalog, loadAccounts } from "./catalog";
import { onSignal } from "./signals";

export type Status = { installed: boolean; logged_in: boolean; install_cmd: string; login_hint: string };
export type LoginRun = { agent: Agent; running: boolean; failed: boolean; msg: string; lines: string[] };
export type AgentState = "wait" | "missing" | "login" | "ok";

// These log in from their own terminal: Facet shows the command instead of running it.
export const TERMINAL_LOGIN: Agent[] = ["claude", "cursor", "opencode"];

type State = {
  status: Partial<Record<Agent, Status>>;
  /** The single login in flight, or the last one's outcome until it is replaced or fades. */
  login: LoginRun | null;
  /** Agent whose chat just failed on auth: needs a login even if a file exists. */
  authFlagged: Agent | null;
};

export const agents = createStore<State>(() => ({ status: {}, login: null, authFlagged: null }));

export function stateOf(s: State, agent: Agent): AgentState {
  const st = s.status[agent];
  if (!st) return "wait";
  if (!st.installed) return "missing";
  return !st.logged_in || s.authFlagged === agent ? "login" : "ok";
}

/** Why a message sent now would surely fail, or null. Unknown status never blocks, and neither
 * does `authFlagged`: only a login made inside Facet clears it, so one made in a terminal would
 * leave the user locked out. */
export function sendBlock(s: State, agent: Agent, account: string): "missing" | "login" | null {
  // Only the principal account's status is known here.
  const picked = catalog.getState().accounts[agent].find((a) => a.id === account);
  if (picked ? !picked.principal : account !== "main") return null;
  const st = s.status[agent];
  if (!st) return null;
  if (!st.installed) return "missing";
  return st.logged_in ? null : "login";
}

export const useAgents = <T>(sel: (s: State) => T) => useStore(agents, sel);
/** Every agent's state, for the dots on the agent selector. */
export function useAgentStates(): Record<Agent, AgentState> {
  const s = useStore(agents);
  return Object.fromEntries(AGENTS.map((a) => [a, stateOf(s, a)])) as Record<Agent, AgentState>;
}

// `force` skips the 10-minute cache of the Antigravity login probe.
export async function refreshStatus(force = false) {
  const next = { ...agents.getState().status };
  await Promise.all(
    AGENTS.map(async (a) => {
      try {
        next[a] = await invoke<Status>("agent_status", { agent: a, force });
      } catch {
        /* keep the last known status */
      }
    }),
  );
  // Only when something changed: rebuilding the controls would drop keyboard focus.
  if (JSON.stringify(next) !== JSON.stringify(agents.getState().status)) agents.setState({ status: next });
}

export const loggingIn = () => agents.getState().login?.running === true;

export async function startLogin(agent: Agent, device = false, account: string | null = null) {
  if (loggingIn()) return;
  agents.setState({
    login: {
      agent,
      running: true,
      failed: false,
      msg: device ? t.agents.makingCode : t.agents.openingBrowser,
      lines: [],
    },
  });
  try {
    await invoke("agent_login", { agent, device, account });
  } catch (e) {
    agents.setState({ login: { agent, running: false, failed: true, msg: String(e), lines: [] } });
  }
}

export function cancelLogin() {
  invoke("agent_login_cancel");
  agents.setState({ login: null });
}

export function startAgents() {
  refreshStatus();
  const offs = [
    listen<{ agent: Agent; state: string; text: string }>("login", ({ agent, state, text }) => {
      const run = agents.getState().login;
      if (run?.agent !== agent || !run.running) return; // late event of a cancelled login
      if (state === "output") {
        agents.setState({ login: { ...run, lines: [...run.lines, text].slice(-6), msg: t.agents.followSteps } });
      } else if (state === "done") {
        const done: LoginRun = { agent, running: false, failed: false, msg: t.agents.connectedDot, lines: [] };
        agents.setState((s) => ({ login: done, authFlagged: s.authFlagged === agent ? null : s.authFlagged }));
        refreshStatus();
        loadAccounts(); // the account that just logged in shows Connected
        setTimeout(() => {
          if (agents.getState().login === done) agents.setState({ login: null });
        }, 3000);
      } else if (state === "error") {
        agents.setState({
          login: {
            agent,
            running: false,
            failed: true,
            msg: backendError(text || "") || t.agents.loginUnfinished,
            lines: [],
          },
        });
      }
    }),
    onSignal(-1, "auth", (agent) => {
      agents.setState({ authFlagged: agent as Agent });
      refreshStatus(); // the install state may be what failed, not the login
    }),
    onSignal(-1, "statusRefresh", () => refreshStatus(true)),
  ];
  // The login happens outside the app (browser, terminal): look again when the user comes back.
  const focus = () => refreshStatus();
  addEventListener("focus", focus);
  return () => {
    for (const off of offs) off();
    removeEventListener("focus", focus);
  };
}
