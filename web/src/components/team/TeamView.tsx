// A team on screen, in place of the split: a board of tasks over the whole area, with one panel
// floating on it for whatever is picked. Logic lives in state/team.ts.
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { AGENT_NAMES, type Agent } from "../../lib/agents";
import { cx, reduceMotion } from "../../lib/format";
import { m } from "../../lib/i18n";
import { arriveArea } from "../../lib/morph";
import { chats } from "../../state/chats";
import { usePane } from "../../state/hooks";
import { getPane } from "../../state/panes";
import {
  addTask,
  approveTeam,
  cancelTeam,
  closeTeam,
  loadRoles,
  type Run,
  selectMember,
  selectTask,
  type TaskState,
  taskState,
  useTeamState,
} from "../../state/team";
import { ProjectMenu } from "../composer/ProjectMenu";
import { Icon } from "../Icon";
import { Pane } from "../Pane";
import { BoardField } from "./BoardField";
import { StatusIcon } from "./StatusIcon";
import { TeamEditor } from "./TeamEditor";
import { Avatar, ChatPanel, memberLabel, TaskPanel } from "./TeamPanel";

const LANES: { state: TaskState; holds: TaskState[]; label: string }[] = [
  { state: "plan", holds: ["plan"], label: "Plan" },
  { state: "running", holds: ["running"], label: "Running" },
  { state: "waiting", holds: ["waiting"], label: "Needs you" },
  { state: "done", holds: ["done", "failed"], label: "Done" },
];
const LEAD_STATUS: Record<string, string> = {
  planning: "planning",
  review: "waiting for your approval",
  working: "waiting for the team",
  merging: "reviewing",
  done: "done",
  failed: "failed",
};

/** Each task's state, from its conversation; re-rendered only when one of them changes. */
function useTaskStates(run: Run | undefined): TaskState[] {
  return useStore(
    chats,
    useShallow((s) =>
      (run?.tasks ?? []).map((t) => taskState(t, t.conv === undefined ? undefined : s.entries[t.conv])),
    ),
  );
}

/** A card that changes lane travels there from where it was. */
function useTravel(board: { current: HTMLElement | null }, moved: string) {
  const seen = useRef(new Map<string, DOMRect>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured when a card may have moved
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = new Map();
    let n = 0;
    for (const el of board.current?.querySelectorAll<HTMLElement>(".team-card") ?? []) {
      const now = el.getBoundingClientRect();
      const id = el.dataset.task ?? "";
      const old = was.get(id);
      seen.current.set(id, now);
      if (!old || reduceMotion() || (old.left === now.left && old.top === now.top)) continue;
      el.animate(
        [{ transform: `translate(${old.left - now.left}px, ${old.top - now.top}px)` }, { transform: "none" }],
        // One after the other, so each can be followed.
        { duration: 340, delay: n++ * 45, easing: "cubic-bezier(.77, 0, .175, 1)", fill: "backwards" },
      );
    }
  }, [moved]);
}

export function TeamView() {
  const id = useTeamState((s) => s.open) as string;
  const team = useTeamState((s) => s.teams.find((t) => t.id === id));
  const leadKey = useTeamState((s) => s.leads[id]);
  const selected = useTeamState((s) => s.selected);
  const editing = useTeamState((s) => s.task);
  const run = useTeamState((s) => s.runs[id]);
  const states = useTaskStates(run);
  const asks = useStore(chats, (s) =>
    Boolean(s.entries[getPane(leadKey)?.conv ?? -1]?.items.some((it) => it.k === "perm" && !it.settled)),
  );
  const [setup, setSetup] = useState(false);
  const known = useTeamState((s) => s.roles);
  const project = usePane(leadKey ?? -1, (p) => p?.project ?? null);
  // Read again as the editor opens: a file made meanwhile is there without a restart.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `setup` is the moment to read
  useEffect(() => {
    void loadRoles(project);
  }, [project?.path, setup]);
  const board = useRef<HTMLElement>(null);
  const stage = run?.stage;
  useTravel(board, `${id} ${stage} ${states.join()}`);
  // The mold the lead was filling breaks into the cards of its plan.
  useLayoutEffect(() => {
    if (stage === "review") arriveArea(".team-card", true);
  }, [stage]);
  // It has no card to say so, and the run waits for the answer.
  useEffect(() => {
    if (asks) selectMember(leadKey);
  }, [asks, leadKey]);
  if (!team || leadKey === undefined) return null;

  const tasks = run?.tasks ?? [];
  const custom = known.filter((r) => team.roles?.includes(r.name)).map((r) => r.name);
  // One per company, with its people in the tooltip: four of the same logo say nothing.
  const crew: Agent[] = [...new Set([team.lead, ...team.members, ...(custom.length ? ["claude" as const] : [])])];
  const who = tasks.find((t) => t.key !== undefined && t.key === selected);
  const over = stage === "done" || stage === "failed";
  const lead = `${AGENT_NAMES[team.lead]} · ${m("lead")}`;

  return (
    <div className="team-view" data-agent={team.lead}>
      <BoardField id={id} />
      <header className="team-head">
        <strong>{team.name}</strong>
        <span className="team-goal">{run?.goal}</span>
        <span className="team-stage" role="status">
          {run && m(run.error ?? LEAD_STATUS[run.stage])}
        </span>
        <span className="team-crew">
          {crew.map((a) => (
            <Avatar key={a} agent={a} tip={[AGENT_NAMES[a], ...(a === "claude" ? custom : [])].join(", ")} />
          ))}
        </span>
        {run && (
          <button
            className="icon-btn"
            type="button"
            aria-label={m("Talk to the lead")}
            data-tip={m("Talk to the lead")}
            aria-pressed={selected === leadKey}
            onClick={() => selectMember(selected === leadKey ? null : leadKey)}
          >
            <Icon id="i-chat" />
          </button>
        )}
        <button
          className="icon-btn"
          type="button"
          aria-label={m("Edit team")}
          data-tip={m("Edit team")}
          aria-expanded={setup}
          onClick={() => setSetup(!setup)}
        >
          <Icon id="i-settings" />
        </button>
        <ProjectMenu paneKey={leadKey} />
        {run && (
          <button className="btn sm link" type="button" onClick={() => cancelTeam(id)}>
            {m(over ? "Clear" : "Cancel")}
          </button>
        )}
        {stage === "review" && (
          <button
            className="btn sm primary"
            type="button"
            disabled={!tasks.some((t) => t.prompt.trim())}
            onClick={() => approveTeam(id)}
          >
            {m("Approve and run")}
          </button>
        )}
        <button className="icon-btn" type="button" aria-label={m("Close")} onClick={closeTeam}>
          <Icon id="w-close" />
        </button>
      </header>
      {setup && <TeamEditor team={team} project={project} done={() => setSetup(false)} />}
      <section className="team-board" ref={board}>
        {LANES.map((lane, n) => {
          const mine = tasks
            .map((task, i) => ({ task, i, s: states[i] ?? "plan" }))
            .filter((x) => lane.holds.includes(x.s));
          return (
            <section
              key={lane.state}
              className="team-lane"
              aria-label={m(lane.label)}
              style={{ "--i": n } as CSSProperties}
            >
              <header>
                <StatusIcon state={lane.state} />
                <h2>{m(lane.label)}</h2>
                <span className="team-count">{mine.length}</span>
              </header>
              <div className="team-cards">
                {mine.map(({ task, i, s }) => (
                  <button
                    key={i}
                    type="button"
                    className={cx("team-card", s === "failed" && "failed")}
                    data-task={i}
                    aria-pressed={task.key === undefined ? editing === i : selected === task.key}
                    onClick={() => (task.key === undefined ? selectTask(i) : selectMember(task.key))}
                  >
                    <span className="team-card-top">
                      {s !== "plan" && <StatusIcon state={s} />}
                      <span className="team-count">{i + 1}</span>
                      <Avatar agent={task.agent} />
                    </span>
                    <span className="team-card-title">
                      {task.title || task.prompt.slice(0, 60) || m("Instructions")}
                    </span>
                    <span className="team-tag" data-agent={task.agent}>
                      {memberLabel(task)}
                    </span>
                  </button>
                ))}
                {lane.state === "plan" && stage === "planning" && <div className="team-mold" aria-hidden="true" />}
                {lane.state === "plan" && stage === "review" && (
                  <button className="team-add" type="button" onClick={() => addTask(id)}>
                    <Icon id="i-plus" />
                    {m("Task")}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </section>
      {!run && (
        <div className="split team-ask">
          <Pane key={leadKey} paneKey={leadKey} />
        </div>
      )}
      {editing !== null && tasks[editing] && stage === "review" && (
        <TaskPanel key={`task-${editing}`} team={team} i={editing} task={tasks[editing]} />
      )}
      {run && selected !== null && (
        <ChatPanel
          key={selected}
          paneKey={selected}
          agent={who?.agent ?? team.lead}
          title={who ? who.title || who.prompt.slice(0, 60) : lead}
          back={who ? `.team-card[data-task="${tasks.indexOf(who)}"]` : ".team-head .icon-btn[aria-pressed]"}
        />
      )}
    </div>
  );
}
