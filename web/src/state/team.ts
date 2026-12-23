// Teams (POC, after Paperclip): a saved group of agents with a lead. The lead turns a goal into
// tasks, the user edits and approves them, each member runs its task in its own conversation (a
// worktree when the team has a folder), and the lead reviews what came back. Every step is a
// normal turn of a normal conversation, so history, permissions and usage work as they do; the
// conversations live in panes kept off the split (`addPane`), shown one at a time by TeamView.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { type Agent, isAgent } from "../lib/agents";
import { invoke } from "../lib/api";
import { m } from "../lib/i18n";
import { leaveArea } from "../lib/morph";
import { prefs } from "../lib/storage";
import {
  crewOf,
  type Draft,
  MAX_TASKS,
  type Member,
  memberName,
  PLAN_OPENING,
  parsePlan,
  REVIEW_OPENING,
  type Role,
  rosterLines,
  type Task,
  taskState,
} from "../lib/team";
import { attachError, pickedAccount, send, setSendIntercept, stopConv } from "./actions";
import { agents, stateOf } from "./agents";
import { chats, dropEntry, getEntry } from "./chats";
import { addPane, dropPanes, getPane, layout, leaves, type Project, setPane, shownElsewhere } from "./panes";
import { onSignal } from "./signals";
import { ui } from "./ui";

/** `roles`: the custom Claude agents picked for it, by name. */
export type Team = { id: string; name: string; lead: Agent; members: Agent[]; roles?: string[] };
export type Stage = "planning" | "review" | "working" | "merging" | "done" | "failed";
/** `conv`: the lead's conversation, as each task has its own. A pane can move on to another. */
export type Run = { stage: Stage; goal: string; tasks: Task[]; conv: number; error?: string };

export type Writing = {
  key: number;
  was: Role | null;
  project: Project | null;
  draft: Draft;
  ask: string;
  asking: boolean;
  before: Draft | null;
};

type State = {
  teams: Team[];
  /** The team on screen, if any: it replaces the split. */
  open: string | null;
  /** The pane whose conversation the chat column shows. */
  selected: number | null;
  /** The task of the plan open for editing. */
  task: number | null;
  /** Each team's lead pane, made the first time the team opens. */
  leads: Record<string, number>;
  runs: Record<string, Run>;
  /** The custom Claude agents there are for the open team's folder. */
  roles: Role[];
  /** The one being written, kept here so that leaving the editor does not throw the text away.
   * `was`: the agent it changes; `project`: the folder it was opened in. `ask`: what Claude is asked
   * to write in it, `asking` while it does, and `before` what that took the place of. */
  writing: Writing | null;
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
  task: null,
  leads: {},
  runs: {},
  roles: [],
  writing: null,
}));
export const useTeamState = <T>(sel: (s: State) => T) => useStore(team, sel);
const saveTeams = (teams: Team[]) => {
  prefs.set(KEY, JSON.stringify(teams));
  team.setState({ teams });
};

export { type Task, type TaskState, taskState } from "../lib/team";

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
  cancelTeam(id); // leaves a new lead's pane, with nothing in it
  const lead = team.getState().leads[id];
  if (team.getState().open === id) closeTeam();
  saveTeams(team.getState().teams.filter((t) => t.id !== id));
  team.setState((s) => {
    const { [id]: _, ...leads } = s.leads;
    return { leads };
  });
  if (lead !== undefined) dropPanes([lead]);
}
/** Reads the custom agents for the folder a team works in: a file made or edited since counts. */
export async function loadRoles(project: Project | null) {
  const roles = await invoke<Role[]>("roles_list", { project: project?.path ?? null }).catch(() => []);
  team.setState({ roles });
  return roles;
}

export const write = (writing: Writing | null) => team.setState({ writing });
let forms = 0;
export const openForm = (was: Role | null, project: Project | null) => {
  const { name = "", description = "", prompt = "", model = null } = was ?? {};
  const draft = { name, description, prompt, model };
  write({ key: ++forms, was, project, draft, ask: "", asking: false, before: null });
};
/** Claude fills the form from a sentence, or changes what is in it. The user still has to save. */
export async function askRole(t: Team) {
  const w = team.getState().writing;
  if (!w || w.asking || !w.ask.trim()) return;
  // The form can be closed, or another one opened, before the answer comes.
  const patch = (f: (now: Writing) => Partial<Writing>) => {
    const now = team.getState().writing;
    if (now?.key === w.key) write({ ...now, ...f(now) });
  };
  write({ ...w, asking: true });
  const { name, description, prompt } = w.draft;
  try {
    const got = await invoke<Draft>("role_write", {
      ask: w.ask.trim(),
      current: name || description || prompt ? { name, description, prompt } : null,
      account: pickedAccount(getPane(team.getState().leads[t.id]) ?? { accountPick: {} }, "claude"),
    });
    patch((now) => ({
      draft: { ...got, model: got.model || now.draft.model },
      before: now.draft,
      ask: "",
      asking: false,
    }));
  } catch (e) {
    patch(() => ({ asking: false }));
    throw e;
  }
}
/** Once an agent called `was` is `now`, or gone. The user's own are in every team; another folder's
 * team can have one by the same name that is not the project's that changed. */
function recast(t: Team, was: Role, now?: string) {
  const swap = (x: Team) =>
    x.roles?.includes(was.name)
      ? { ...x, roles: x.roles.flatMap((r) => (r !== was.name ? [r] : now ? [now] : [])) }
      : x;
  saveTeams(team.getState().teams.map((x) => (was.source === "user" || x.id === t.id ? swap(x) : x)));
}
/** After a change: for the folder the team is in now, which may not be the one it was written for. */
const reload = (t: Team) => loadRoles(getPane(team.getState().leads[t.id])?.project ?? null);

/** Writes the agent in the form; a new one joins the team it was made in. */
export async function saveRole(t: Team, { was, project, draft }: Writing) {
  const name = draft.name.trim().replace(/\s+/g, " "); // as Rust writes it
  const args = { project: project?.path ?? null, was: was?.name ?? null, draft: { ...draft, name } };
  await invoke("role_save", args);
  if (!was) updateTeam(t.id, { roles: [...(teamOf(t.id)?.roles ?? []).filter((r) => r !== name), name] });
  else if (was.name !== name) recast(t, was, name);
  write(null);
  await reload(t);
}
export async function deleteRole(t: Team, was: Role, project: Project | null) {
  await invoke("role_delete", { project: project?.path ?? null, name: was.name });
  recast(t, was);
  write(null);
  await reload(t);
}

const teamOf = (id: string) => team.getState().teams.find((t) => t.id === id);

/** What is drawn on each side of the way in and out of a board (lib/morph.ts). */
export const AREA = "#app :is(.composer, .team-lane, .team-card)";

/** A lead that has not said anything. A team is not tied to a folder: it starts in Chat. */
const freshLead = (id: string, patch: Parameters<typeof addPane>[0]) => {
  const key = addPane({ mode: "chat", project: null, dir: null, worktree: false, draft: "", ...patch });
  team.setState((s) => ({ leads: { ...s.leads, [id]: key } }));
  return key;
};

export function openTeam(id: string) {
  const t = teamOf(id);
  const s = team.getState();
  if (!t || s.open === id) return;
  if (s.open === null) leaveArea(AREA);
  if (s.leads[id] === undefined || !getPane(s.leads[id])) freshLead(id, { agent: t.lead });
  ui.setState({ settings: false });
  team.setState({ open: id, selected: null, task: null });
}
export function closeTeam() {
  if (team.getState().open === null) return;
  leaveArea(AREA);
  team.setState({ open: null, selected: null, task: null });
  // Clicking in the team's chat focused a pane off the split; the sidebar and shortcuts act on the
  // focused one, so it goes back to one on screen.
  const { focused } = layout.getState();
  if (!leaves().includes(focused)) layout.setState({ focused: leaves()[0] });
}
/** The pane the user is looking at: the team's chat, or the split's focused one. */
export const onScreen = () => {
  const s = team.getState();
  return s.open === null ? layout.getState().focused : (s.selected ?? s.leads[s.open]);
};
/** One panel floats over the board: a chat, or a task of the plan. */
export const selectMember = (key: number | null) => team.setState({ selected: key, task: null });
export const selectTask = (task: number) => team.setState({ task, selected: null });
/** Opens the lead's chat by itself, unless the user is reading something else. */
const showLead = (id: string) => {
  const s = team.getState();
  if (s.open === id && s.selected === null && s.task === null) selectMember(s.leads[id]);
};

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

function planPrompt(goal: string, lead: Agent, members: Member[], known: Role[], project: Project | null) {
  return [
    `${PLAN_OPENING}${project ? " Do not change files yourself in this turn." : ""}`,
    `Goal: ${goal}`,
    "",
    `You are the lead (${lead}). Team members, by the name to use in the plan:`,
    ...rosterLines(members, known),
    "",
    ...(members.some((m) => m.role)
      ? [
          "Use only the members this goal needs; one can take more than one task. They start together and none sees another's result, so give reviews and tests only over code that already exists.",
        ]
      : []),
    `Split the goal into 1 to ${MAX_TASKS} independent tasks that can run in parallel.`,
    project?.git
      ? "Each task runs in its own git worktree of this project."
      : project
        ? "All tasks work in this same folder at the same time: no two may touch the same file."
        : "There is no project folder: tasks are research, writing or reasoning.",
    "Each task prompt must stand alone: the member sees only that prompt, not this conversation.",
    "Explain the plan in two or three lines, then end with exactly one fenced block:",
    "```team",
    `[{"agent": "${memberName(members[0])}", "title": "short title", "prompt": "full instructions"}]`,
    "```",
  ].join("\n");
}

/** In the list a chat goes by its first words, which here are the instructions around the goal. */
const nameChat = (id: string | null | undefined, title: string) => {
  if (id && title) invoke("conv_rename", { id, title: title.slice(0, 60) }).catch(() => {});
};

/** Resolves once conversation `conv` has nothing left to answer, or is not `wanted` any more; true
 * when the user stopped its last answer. */
function idle(conv: number, wanted = () => true): Promise<boolean> {
  return new Promise((done) => {
    let stopped = false;
    const going = () => {
      const e = getEntry(conv);
      if (e?.busy) stopped = e.stopping && !e.sendingNow;
      return !!e && (e.busy || e.queue.length > 0) && wanted();
    };
    // Looked at twice: between a turn and the queued message that follows it, it is idle for an instant.
    const check = () => {
      if (going()) return;
      queueMicrotask(() => {
        if (going()) return;
        off();
        done(stopped);
      });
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

/** The members who can take a task now. */
export const members = (t: Team) => {
  const s = agents.getState();
  return crewOf(t, (a) => stateOf(s, a) === "ok", team.getState().roles);
};

/** The team's goal, typed in the lead's composer, becomes a plan instead of a plain message. */
export async function startTeam(id: string) {
  const t = teamOf(id);
  const key = team.getState().leads[id];
  const p = key !== undefined ? getPane(key) : undefined;
  if (!t || !p) return;
  const goal = p.draft.trim();
  if (!goal || getEntry(p.conv)?.busy || running(team.getState().runs[id])) return;
  if (!p.chatting) setPane(key, { mode: p.project ? "code" : "chat" });
  const conv = p.conv;
  const from = getEntry(conv)?.items.length ?? 0;
  const run: Run = { stage: "planning", goal, tasks: [], conv };
  team.setState((s) => ({ runs: { ...s.runs, [id]: run } }));
  setPane(key, { draft: "" });
  const known = await loadRoles(p.project);
  if (!alive(id, run)) return;
  const allowed = members(t);
  await send(key, planPrompt(goal, t.lead, allowed, known, p.project));
  nameChat(getEntry(conv)?.id, goal);
  await idle(conv, () => alive(id, run));
  if (!alive(id, run)) return;
  const reply = replyAfter(conv, from);
  const tasks = reply && !reply.error ? parsePlan(reply.text, allowed) : [];
  if (team.getState().open === id) leaveArea(".team-mold");
  put(id, tasks.length ? { stage: "review", tasks } : { stage: "failed", error: "Team: no plan came back" });
  if (!tasks.length) showLead(id); // its answer says why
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
  team.setState({ task: null });
}
export function addTask(id: string) {
  const run = team.getState().runs[id];
  const t = teamOf(id);
  if (run?.stage !== "review" || !t) return;
  put(id, { tasks: [...run.tasks, { ...members(t)[0], title: "", prompt: "" }] });
  selectTask(run.tasks.length);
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
        role: t.role ?? null,
        fixedModel: team.getState().roles.find((r) => r.name === t.role)?.model ?? null,
        mode: lead.project ? "code" : "chat",
        project: lead.project,
        dir: lead.project?.path ?? null,
        // One worktree per task is what keeps parallel edits from stepping on each other.
        worktree: !!lead.project?.git,
        title: t.title || null,
      });
      return { ...t, key, conv: getPane(key).conv };
    });
  if (!tasks.length) return;
  put(id, { stage: "working", tasks });
  team.setState({ task: null });
  const working = team.getState().runs[id];
  const convs = tasks.map((t) => t.conv as number);
  await Promise.all(
    tasks.map(async (t, i) => {
      await send(t.key as number, t.prompt);
      nameChat(getEntry(convs[i])?.id, t.title);
    }),
  );
  const stopped = await Promise.all(convs.map((c) => idle(c, () => alive(id, working))));
  if (!alive(id, working)) return;
  // Nothing to review: the lead's turn would only spend the plan to say so.
  if (!tasks.some((t, i) => !stopped[i] && taskState(t, getEntry(convs[i])) === "done"))
    return put(id, { stage: "failed", error: "Team: no task finished" });
  put(id, { stage: "merging" });
  showLead(id);
  const merging = team.getState().runs[id];
  const leadConv = run.conv;
  await idle(leadConv, () => alive(id, merging)); // the user may be asking it something
  const from = getEntry(leadConv)?.items.length ?? 0;
  const parts = tasks.map((t, i) => {
    const e = getEntry(convs[i]);
    const last = e?.items.findLast((it) => it.k === "assistant");
    const text = (last?.k === "assistant" && (last.text || (last.error && `Failed: ${last.error}`))) || "(no reply)";
    const cut = text.length > REPORT_CHARS ? `${text.slice(0, REPORT_CHARS)}\n…(cut)` : text;
    return `## ${i + 1}. ${t.title} (${memberName(t)})\n${cut}`;
  });
  if (!alive(id, merging)) return;
  await send(
    leadKey,
    [
      `${REVIEW_OPENING}${lead.project?.git ? " Each task ran in its own worktree, so its changes are not in your folder yet." : ""}`,
      "Review the reports below: say what looks done, what is missing or risky, and the next step.",
      "",
      ...parts,
    ].join("\n"),
  );
  await idle(leadConv, () => alive(id, merging));
  if (!alive(id, merging)) return;
  put(
    id,
    replyAfter(leadConv, from) ? { stage: "done" } : { stage: "failed", error: "Team: the review did not finish" },
  );
}

/** Ends a run, or clears a finished one. The next goal goes to a new conversation: the old one
 * would be paid for again on every turn. */
export function cancelTeam(id: string) {
  const { runs, leads } = team.getState();
  const run = runs[id];
  const old = getPane(leads[id]);
  if (!run || !old) return;
  const keys = [old.key, ...run.tasks.flatMap((t) => (t.key === undefined ? [] : [t.key]))];
  freshLead(id, {
    agent: teamOf(id)?.lead ?? old.agent,
    project: old.project,
    dir: old.project?.path ?? null,
    mode: old.project ? "code" : "chat",
    // Unfinished, the goal comes back to be changed and sent again.
    draft: run.stage === "done" ? "" : run.goal,
  });
  team.setState((s) => {
    const { [id]: _, ...rest } = s.runs;
    return { runs: rest, ...(s.open === id && { selected: null, task: null }) };
  });
  const convs = new Set([run.conv, old.conv, ...run.tasks.flatMap((t) => (t.conv === undefined ? [] : [t.conv]))]);
  dropPanes(keys);
  for (const conv of convs) {
    if (getEntry(conv)?.busy) void stopConv(conv);
    // Its last events are still to come; no pane is left to let go of it after them.
    void idle(conv).then(() => {
      if (!shownElsewhere(conv, -1)) dropEntry(conv);
    });
  }
}

/** What Enter does in a team's chat, when it is not just a message. The lead's turns the typed goal
 * into a plan while the team has no run; after that the lead is a normal chat. */
const onSend = (key: number) => {
  const { leads, runs } = team.getState();
  const p = getPane(key);
  if (!p || leaves().includes(key)) return false;
  const id = Object.keys(leads).find((k) => leads[k] === key);
  if (/^\/clear$/i.test(p.draft.trim())) {
    setPane(key, { draft: "" });
    if (id && runs[id] && !running(runs[id])) cancelTeam(id);
    return true;
  }
  if (!id || runs[id]) return false;
  if (p.attached.length || p.mentions.length || p.skills.length)
    attachError(key, m("A team's goal is only text: remove what is attached."));
  else void startTeam(id);
  return true;
};

/** A chat of a team was deleted from the list. */
function onGone(conv: string) {
  const is = (c: number | undefined) => c !== undefined && getEntry(c)?.id === conv;
  for (const [id, run] of Object.entries(team.getState().runs)) {
    const task = run.tasks.find((t) => is(t.conv));
    if (is(run.conv) || (task && running(run))) cancelTeam(id);
    else if (task) {
      put(id, { tasks: run.tasks.filter((t) => t !== task) });
      if (team.getState().selected === task.key) selectMember(null);
      dropPanes([task.key as number]);
    }
  }
}

/** Called once the app is up: at import time actions.ts may still be loading (they import each other). */
export function startTeams() {
  setSendIntercept(onSend);
  const offs = [
    onSignal(-1, "convGone", (id) => onGone(String(id))),
    // Settings are drawn in the first pane, which the team view hides.
    ui.subscribe((s, prev) => {
      if (s.settings && !prev.settings) closeTeam();
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
