// Teams (POC, after Paperclip): a saved group of agents with a lead. The lead turns a goal into
// tasks, the user edits and approves them, each member runs its task in its own conversation (a
// worktree when the team has a folder), and the lead reviews what came back. Every step is a
// normal turn of a normal conversation, so history, permissions and usage work as they do; the
// conversations live in panes kept off the split (`addPane`), shown one at a time by TeamView.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { AGENT_NAMES, type Agent, isAgent } from "../lib/agents";
import { prefs } from "../lib/storage";
import { send, setSendIntercept, stopReply } from "./actions";
import { agents, stateOf } from "./agents";
import { chats, dropEntry, type Entry, getEntry } from "./chats";
import { addPane, dropPanes, getPane, layout, leaves, setPane } from "./panes";

export type Team = { id: string; name: string; lead: Agent; members: Agent[] };
export type Task = { agent: Agent; title: string; prompt: string; key?: number };
export type Stage = "planning" | "review" | "working" | "merging" | "done" | "failed";
export type Run = { stage: Stage; goal: string; tasks: Task[]; error?: string };
export type TaskState = "plan" | "running" | "waiting" | "done" | "failed";

type State = {
  teams: Team[];
  /** The team on screen, if any: it replaces the split. */
  open: string | null;
  /** The pane whose conversation the chat column shows. */
  selected: number | null;
  /** Each team's lead pane, made the first time the team opens. */
  leads: Record<string, number>;
  runs: Record<string, Run>;
};

const KEY = "facet.teams";
const loadTeams = (): Team[] => {
  const list = prefs.json<Team[]>(KEY, []);
  const ok = Array.isArray(list)
    ? list.filter((t) => t && typeof t.id === "string" && isAgent(t.lead) && Array.isArray(t.members))
    : [];
  return ok.length ? ok : [{ id: "default", name: "Team", lead: "claude", members: ["codex", "gemini"] }];
};

export const team = createStore<State>(() => ({
  teams: loadTeams(),
  open: null,
  selected: null,
  leads: {},
  runs: {},
}));
export const useTeamState = <T>(sel: (s: State) => T) => useStore(team, sel);
const saveTeams = (teams: Team[]) => {
  prefs.set(KEY, JSON.stringify(teams));
  team.setState({ teams });
};

// ---------- Teams
export function newTeam(name: string) {
  const t: Team = { id: crypto.randomUUID(), name, lead: "claude", members: ["codex"] };
  saveTeams([...team.getState().teams, t]);
  openTeam(t.id);
}
export function updateTeam(id: string, patch: Partial<Omit<Team, "id">>) {
  saveTeams(team.getState().teams.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const lead = team.getState().leads[id];
  // A lead that has not started talking follows the pick; one mid-conversation keeps its agent.
  if (patch.lead && lead !== undefined && !getPane(lead)?.chatting) setPane(lead, { agent: patch.lead });
}
export function deleteTeam(id: string) {
  cancelTeam(id);
  const lead = team.getState().leads[id];
  if (team.getState().open === id) closeTeam();
  saveTeams(team.getState().teams.filter((t) => t.id !== id));
  team.setState((s) => {
    const { [id]: _, ...leads } = s.leads;
    return { leads };
  });
  if (lead !== undefined && !getEntry(getPane(lead)?.conv ?? -1)?.busy) dropPanes([lead]);
}
const teamOf = (id: string) => team.getState().teams.find((t) => t.id === id);

export function openTeam(id: string) {
  const t = teamOf(id);
  if (!t) return;
  let lead = team.getState().leads[id];
  if (lead === undefined || !getPane(lead)) {
    // A team is not tied to a folder: it starts in Chat, and picking one turns on Código.
    lead = addPane({ agent: t.lead, mode: "chat", project: null, dir: null });
    const key = lead;
    team.setState((s) => ({ leads: { ...s.leads, [id]: key } }));
  }
  team.setState({ open: id, selected: lead });
}
export function closeTeam() {
  team.setState({ open: null, selected: null });
  // Clicking in the team's chat focused a pane off the split; the sidebar and shortcuts act on the
  // focused one, so it goes back to one on screen.
  const { focused } = layout.getState();
  if (!leaves().includes(focused)) layout.setState({ focused: leaves()[0] });
}
export const selectMember = (key: number) => team.setState({ selected: key });

// ---------- Runs
const put = (id: string, patch: Partial<Run>) =>
  team.setState((s) => {
    const run = s.runs[id];
    return run ? { runs: { ...s.runs, [id]: { ...run, ...patch } } } : s;
  });
const alive = (id: string, run: Run) => team.getState().runs[id] === run;
export const running = (run: Run | undefined) => !!run && run.stage !== "done" && run.stage !== "failed";

// A member's reply is pasted into the lead's review: capped so one chatty agent does not fill
// the lead's context.
const REPORT_CHARS = 4000;
const MAX_TASKS = 6;

function planPrompt(goal: string, lead: Agent, members: Agent[], code: boolean) {
  return [
    `You lead a team of AI agents.${code ? " Do not change files yourself in this turn." : ""}`,
    `Goal: ${goal}`,
    "",
    `Team members: ${members.map((a) => `${a} (${AGENT_NAMES[a]})`).join(", ")}. You are ${lead}.`,
    `Split the goal into 1 to ${MAX_TASKS} independent tasks that can run in parallel.`,
    code
      ? "Each task runs in its own git worktree of this project."
      : "There is no project folder: tasks are research, writing or reasoning.",
    "Each task prompt must stand alone: the member sees only that prompt, not this conversation.",
    "Explain the plan in two or three lines, then end with exactly one fenced block:",
    "```team",
    '[{"agent": "codex", "title": "short title", "prompt": "full instructions"}]',
    "```",
  ].join("\n");
}

/** The ```team block of a reply, checked: unknown agents and empty tasks are dropped. */
export function parsePlan(text: string, allowed: Agent[]): Task[] {
  const block = /```team\s*\n([\s\S]*?)```/.exec(text)?.[1];
  if (!block) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(block);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (t): t is Task =>
        t &&
        isAgent(t.agent) &&
        allowed.includes(t.agent) &&
        typeof t.title === "string" &&
        typeof t.prompt === "string" &&
        t.prompt.trim() !== "",
    )
    .slice(0, MAX_TASKS)
    .map(({ agent, title, prompt }) => ({ agent, title: title.trim() || prompt.slice(0, 60), prompt }));
}

/** Resolves once conversation `conv` is not answering, or once the run it belongs to is gone. */
function idle(conv: number, id: string, run: Run): Promise<void> {
  return new Promise((done) => {
    const check = () => {
      if (getEntry(conv)?.busy && alive(id, run)) return;
      off();
      done();
    };
    const off = chats.subscribe(check);
    queueMicrotask(check);
  });
}

/** The reply written after the conversation had `from` items: an older one must not count. */
const replyAfter = (conv: number, from: number) => {
  const last = getEntry(conv)
    ?.items.slice(from)
    .findLast((it) => it.k === "assistant" && it.text);
  return last?.k === "assistant" ? last : null;
};

/** The members who can take a task: logged in, and not the lead (the lead plans and reviews). */
export const members = (t: Team) => {
  const s = agents.getState();
  const ok = t.members.filter((a) => a !== t.lead && stateOf(s, a) === "ok");
  return ok.length ? ok : [t.lead];
};

/** The team's goal, typed in the lead's composer, becomes a plan instead of a plain message. */
export async function startTeam(id: string) {
  const t = teamOf(id);
  const key = team.getState().leads[id];
  const p = key !== undefined ? getPane(key) : undefined;
  if (!t || !p) return;
  const goal = p.draft.trim();
  if (!goal || getEntry(p.conv)?.busy || running(team.getState().runs[id])) return;
  const code = !!p.project;
  if (!p.chatting) setPane(key, { mode: code ? "code" : "chat" });
  const allowed = members(t);
  const conv = p.conv;
  const from = getEntry(conv)?.items.length ?? 0;
  const run: Run = { stage: "planning", goal, tasks: [] };
  team.setState((s) => ({ runs: { ...s.runs, [id]: run } }));
  setPane(key, { draft: "" });
  await send(key, planPrompt(goal, t.lead, allowed, code));
  await idle(conv, id, run);
  if (!alive(id, run)) return;
  const reply = getPane(key)?.conv === conv ? replyAfter(conv, from) : null;
  const tasks = reply && !reply.error ? parsePlan(reply.text, allowed) : [];
  put(id, tasks.length ? { stage: "review", tasks } : { stage: "failed", error: "Team: no plan came back" });
}

export function editTask(id: string, i: number, patch: Partial<Omit<Task, "key">>) {
  const run = team.getState().runs[id];
  if (run?.stage !== "review") return;
  put(id, { tasks: run.tasks.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
}
export function removeTask(id: string, i: number) {
  const run = team.getState().runs[id];
  if (run?.stage !== "review") return;
  put(id, { tasks: run.tasks.filter((_, j) => j !== i) });
}
export function addTask(id: string) {
  const run = team.getState().runs[id];
  const t = teamOf(id);
  if (run?.stage !== "review" || !t) return;
  put(id, { tasks: [...run.tasks, { agent: members(t)[0], title: "", prompt: "" }] });
}

export async function approveTeam(id: string) {
  const run = team.getState().runs[id];
  const leadKey = team.getState().leads[id];
  const lead = leadKey !== undefined ? getPane(leadKey) : undefined;
  if (run?.stage !== "review" || !lead) return;
  const tasks: Task[] = run.tasks
    .filter((t) => t.prompt.trim())
    .map((t) => {
      const key = addPane({
        agent: t.agent,
        mode: lead.project ? "code" : "chat",
        project: lead.project,
        dir: lead.project?.path ?? null,
        // One worktree per task is what keeps parallel edits from stepping on each other.
        worktree: !!lead.project?.git,
        title: t.title || null,
      });
      return { ...t, key };
    });
  if (!tasks.length) return;
  put(id, { stage: "working", tasks });
  const working = team.getState().runs[id];
  // Read now: what a member's pane shows may change, the conversation it ran in may not.
  const convs = tasks.map((t) => getPane(t.key as number)?.conv ?? -1);
  await Promise.all(tasks.map((t) => send(t.key as number, t.prompt)));
  await Promise.all(convs.map((c) => idle(c, id, working)));
  if (!alive(id, working)) return;
  put(id, { stage: "merging" });
  const merging = team.getState().runs[id];
  const leadConv = getPane(leadKey)?.conv ?? -1;
  const from = getEntry(leadConv)?.items.length ?? 0;
  const parts = tasks.map((t, i) => {
    const e = getEntry(convs[i]);
    const last = e?.items.findLast((it) => it.k === "assistant");
    const text = (last?.k === "assistant" && (last.text || (last.error && `Failed: ${last.error}`))) || "(no reply)";
    const cut = text.length > REPORT_CHARS ? `${text.slice(0, REPORT_CHARS)}\n…(cut)` : text;
    return `## ${i + 1}. ${t.title} (${t.agent})\n${cut}`;
  });
  if (!alive(id, merging)) return;
  await send(
    leadKey,
    [
      `The team finished.${lead.project ? " Each task ran in its own worktree, so its changes are not in your folder yet." : ""}`,
      "Review the reports below: say what looks done, what is missing or risky, and the next step.",
      "",
      ...parts,
    ].join("\n"),
  );
  await idle(leadConv, id, merging);
  if (!alive(id, merging)) return;
  put(
    id,
    replyAfter(leadConv, from) ? { stage: "done" } : { stage: "failed", error: "Team: the review did not finish" },
  );
}

export function cancelTeam(id: string) {
  const run = team.getState().runs[id];
  if (!run) return;
  for (const t of run.tasks)
    if (t.key !== undefined && getEntry(getPane(t.key)?.conv ?? -1)?.busy) void stopReply(t.key);
  const lead = team.getState().leads[id];
  if (lead !== undefined && (run.stage === "planning" || run.stage === "merging")) void stopReply(lead);
  team.setState((s) => {
    const { [id]: _, ...rest } = s.runs;
    const lead = s.leads[id];
    return { runs: rest, selected: s.open === id ? (lead ?? null) : s.selected };
  });
  // Members' panes go with the run; a reply still streaming keeps its entry until it ends, and
  // the conversation stays in the history either way.
  const keys = run.tasks.flatMap((t) => (t.key === undefined ? [] : [t.key]));
  for (const k of keys) {
    const e = getEntry(getPane(k)?.conv ?? -1);
    if (e && !e.busy) dropEntry(e.conv);
  }
  dropPanes(keys);
}

/** Where a task is, read from its conversation. */
export function taskState(t: Task, e: Entry | undefined): TaskState {
  if (t.key === undefined) return "plan";
  if (!e) return "failed";
  if (e.items.some((it) => it.k === "perm" && !it.settled)) return "waiting";
  const last = e.items.findLast((it) => it.k === "assistant");
  // Before its first reply starts (just made, send in flight) the task is already on its way.
  if (e.busy || !last) return "running";
  return last.k === "assistant" && last.error ? "failed" : "done";
}

// The lead's Enter turns the typed goal into a plan while the team has no run; once a run exists
// (going, or finished and not cleared) the lead is a normal chat, for questions about the result.
setSendIntercept((key) => {
  const s = team.getState();
  const id = Object.keys(s.leads).find((k) => s.leads[k] === key);
  const p = getPane(key);
  if (!id || s.runs[id] || !p?.draft.trim() || getEntry(p.conv)?.busy) return false;
  void startTeam(id);
  return true;
});
