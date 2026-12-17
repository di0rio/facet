// A team on screen, in place of the split: the board of tasks in the middle, the members' pets
// under it, and on the right the conversation of the member picked (the lead's by default), with
// its own composer: typing there talks to that member only. Logic lives in state/team.ts.
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { AGENT_NAMES, AGENTS, type Agent } from "../../lib/agents";
import { cx } from "../../lib/format";
import { m } from "../../lib/i18n";
import { createMascot, type Mascot } from "../../lib/mascot";
import { chats } from "../../state/chats";
import { getPane } from "../../state/panes";
import {
  addTask,
  approveTeam,
  cancelTeam,
  closeTeam,
  deleteTeam,
  editTask,
  members,
  type Run,
  removeTask,
  selectMember,
  type Task,
  type TaskState,
  type Team,
  taskState,
  updateTeam,
  useTeamState,
} from "../../state/team";
import { ProjectMenu } from "../composer/ProjectMenu";
import { Pane } from "../Pane";

const COLUMNS: { state: TaskState[]; label: string }[] = [
  { state: ["plan"], label: "Plan" },
  { state: ["running"], label: "Running" },
  { state: ["waiting"], label: "Needs you" },
  { state: ["done", "failed"], label: "Done" },
];

const LEAD_STATUS: Record<string, string> = {
  planning: "planning",
  review: "waiting for your approval",
  working: "waiting for the team",
  merging: "reviewing",
  done: "done",
  failed: "no plan",
};
const TASK_STATUS: Record<TaskState, string> = {
  plan: "in the plan",
  running: "working",
  waiting: "needs permission",
  done: "done",
  failed: "failed",
};

/** Each task's state, from its conversation; re-rendered only when one of them changes. */
function useTaskStates(run: Run | undefined): TaskState[] {
  return useStore(
    chats,
    useShallow((s) =>
      (run?.tasks ?? []).map((t) =>
        taskState(t, t.key === undefined ? undefined : s.entries[getPane(t.key)?.conv ?? -1]),
      ),
    ),
  );
}

function Pet({ agent, working }: { agent: Agent; working: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const pet = useRef<Mascot | null>(null);
  useEffect(() => {
    const p = createMascot();
    pet.current = p;
    if (host.current) p.mount(host.current);
    return () => {
      p.destroy();
      pet.current = null;
    };
  }, []);
  useEffect(() => pet.current?.setAgent(agent), [agent]);
  useEffect(() => pet.current?.setWorking(working), [working]);
  return <div className="team-pet" ref={host} />;
}

function PlanCard({ id, i, task, team }: { id: string; i: number; task: Task; team: Team }) {
  // The plan's own pick stays listed even when that agent is logged out, or the select would show
  // another name than the one the task will run with.
  const choices = [...new Set([task.agent, ...members(team)])];
  return (
    <div className="team-card editing" data-agent={task.agent}>
      <div className="team-card-head">
        <select
          className="team-select"
          aria-label={m("Agent")}
          value={task.agent}
          onChange={(e) => editTask(id, i, { agent: e.target.value as Agent })}
        >
          {choices.map((a) => (
            <option key={a} value={a}>
              {AGENT_NAMES[a]}
            </option>
          ))}
        </select>
        <button className="btn sm link" type="button" onClick={() => removeTask(id, i)}>
          {m("Remove")}
        </button>
      </div>
      <input
        className="team-input"
        aria-label={m("Title")}
        placeholder={m("Title")}
        value={task.title}
        onChange={(e) => editTask(id, i, { title: e.target.value })}
      />
      <textarea
        className="team-input"
        aria-label={m("Instructions")}
        placeholder={m("Instructions")}
        rows={4}
        value={task.prompt}
        onChange={(e) => editTask(id, i, { prompt: e.target.value })}
      />
    </div>
  );
}

function TeamEditor({ team, done }: { team: Team; done: () => void }) {
  const toggle = (a: Agent) =>
    updateTeam(team.id, {
      members: team.members.includes(a) ? team.members.filter((x) => x !== a) : [...team.members, a],
    });
  return (
    <div className="team-editor">
      <input
        className="team-input"
        aria-label={m("Team name")}
        value={team.name}
        onChange={(e) => updateTeam(team.id, { name: e.target.value })}
      />
      <div className="team-editor-row">
        <span className="team-muted">{m("Lead")}</span>
        <select
          className="team-select"
          aria-label={m("Lead")}
          value={team.lead}
          onChange={(e) => updateTeam(team.id, { lead: e.target.value as Agent })}
        >
          {AGENTS.map((a) => (
            <option key={a} value={a}>
              {AGENT_NAMES[a]}
            </option>
          ))}
        </select>
      </div>
      <div className="team-editor-row">
        <span className="team-muted">{m("Members")}</span>
        {AGENTS.filter((a) => a !== team.lead).map((a) => (
          <button
            key={a}
            type="button"
            className="team-chip"
            data-agent={a}
            aria-pressed={team.members.includes(a)}
            onClick={() => toggle(a)}
          >
            {AGENT_NAMES[a]}
          </button>
        ))}
      </div>
      <div className="team-editor-row">
        <button className="btn sm" type="button" onClick={done}>
          {m("Done")}
        </button>
        <button className="btn sm link" type="button" onClick={() => deleteTeam(team.id)}>
          {m("Delete team")}
        </button>
      </div>
    </div>
  );
}

export function TeamView() {
  const id = useTeamState((s) => s.open) as string;
  const team = useTeamState((s) => s.teams.find((t) => t.id === id));
  const leadKey = useTeamState((s) => s.leads[id]);
  const selected = useTeamState((s) => s.selected) ?? leadKey;
  const run = useTeamState((s) => s.runs[id]);
  const states = useTaskStates(run);
  const [editing, setEditing] = useState(false);
  if (!team || leadKey === undefined) return null;

  const tasks = run?.tasks ?? [];
  const stateOfAgent = (a: Agent): string => {
    const mine = tasks.map((t, i) => ({ t, s: states[i] })).filter((x) => x.t.agent === a);
    for (const s of ["waiting", "running", "plan", "failed", "done"] as TaskState[])
      if (mine.some((x) => x.s === s)) return TASK_STATUS[s];
    return "free";
  };
  const keyOfAgent = (a: Agent) => (a === team.lead ? leadKey : tasks.find((t) => t.agent === a)?.key);
  const who = selected === leadKey ? undefined : tasks.find((t) => t.key === selected);
  const crew: Agent[] = [team.lead, ...team.members.filter((a) => a !== team.lead)];

  return (
    <div className="team-view">
      <div className="team-main" data-agent={team.lead}>
        <header className="team-head">
          <div className="team-title">
            <strong>{team.name}</strong>
            <span className="team-muted">{run?.goal ?? m("Type a goal for the lead on the right")}</span>
          </div>
          <div className="team-head-actions">
            <ProjectMenu paneKey={leadKey} />
            <button className="btn sm" type="button" onClick={() => setEditing(!editing)}>
              {m("Edit team")}
            </button>
            <button className="btn sm link" type="button" onClick={closeTeam}>
              {m("Close")}
            </button>
          </div>
        </header>
        {editing && <TeamEditor team={team} done={() => setEditing(false)} />}
        <section className={cx("team-board", run?.stage === "review" && "reviewing")}>
          {/* Once the plan is approved its column is empty for good: the board keeps the room. */}
          {COLUMNS.filter(
            (col) => col.label !== "Plan" || !run || run.stage === "planning" || run.stage === "review",
          ).map((col) => (
            <div key={col.label} className="team-col">
              <div className="team-col-head">
                <span>{m(col.label)}</span>
                <span className="team-count">
                  {tasks.filter((_, i) => col.state.includes(states[i] ?? "plan")).length}
                </span>
              </div>
              {tasks.map((t, i) => {
                const s = states[i] ?? "plan";
                if (!col.state.includes(s)) return null;
                if (s === "plan" && run?.stage === "review")
                  // biome-ignore lint/suspicious/noArrayIndexKey: a task's place in the plan is its identity until it runs
                  return <PlanCard key={i} id={id} i={i} task={t} team={team} />;
                return (
                  <button
                    // biome-ignore lint/suspicious/noArrayIndexKey: see above
                    key={i}
                    type="button"
                    className={cx("team-card", t.key === selected && "on", s === "failed" && "failed")}
                    data-agent={t.agent}
                    onClick={() => t.key !== undefined && selectMember(t.key)}
                  >
                    <span className="team-card-agent">{AGENT_NAMES[t.agent]}</span>
                    <span className="team-card-title">{t.title || t.prompt.slice(0, 60)}</span>
                    <span className="team-muted">{m(TASK_STATUS[s])}</span>
                  </button>
                );
              })}
              {col.label === "Plan" && run?.stage === "review" && (
                <>
                  <button className="btn sm link" type="button" onClick={() => addTask(id)}>
                    {m("+ Task")}
                  </button>
                  {/* Under the plan it approves: the control sits by what it acts on. */}
                  <button className="btn sm queue-now" type="button" onClick={() => approveTeam(id)}>
                    {m("Approve and run")}
                  </button>
                </>
              )}
            </div>
          ))}
        </section>
        <div className="team-plan-bar">
          {run?.error && <span className="team-muted">{m(run.error)}</span>}
          {run && (
            <button className="btn sm link" type="button" onClick={() => cancelTeam(id)}>
              {run.stage === "done" || run.stage === "failed" ? m("Clear") : m("Cancel")}
            </button>
          )}
        </div>
        <div className="team-dock">
          {crew.map((a) => {
            const key = keyOfAgent(a);
            const status = a === team.lead ? (run ? LEAD_STATUS[run.stage] : "free") : stateOfAgent(a);
            return (
              <button
                key={a}
                type="button"
                className={cx("team-seat", key !== undefined && key === selected && "on")}
                data-agent={a}
                disabled={key === undefined}
                onClick={() => key !== undefined && selectMember(key)}
              >
                <span className="team-bubble">{m(status)}</span>
                <Pet agent={a} working={status === "working" || status === "planning" || status === "reviewing"} />
                <span className="team-seat-name">
                  {AGENT_NAMES[a]}
                  {a === team.lead ? ` · ${m("lead")}` : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="team-chat-wrap" data-agent={who?.agent ?? team.lead}>
        {/* Where the next message goes: the lead, or the member picked on the board. */}
        <div className="team-chat-who">
          <span>
            {AGENT_NAMES[who?.agent ?? team.lead]}
            {who ? "" : ` · ${m("lead")}`}
          </span>
          {who && <span className="team-muted">{who.title || who.prompt.slice(0, 60)}</span>}
        </div>
        <div className="split team-chat">
          <Pane key={selected} paneKey={selected} />
        </div>
      </div>
    </div>
  );
}
