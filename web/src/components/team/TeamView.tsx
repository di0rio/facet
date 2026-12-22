// A team on screen, in place of the split: a board of tasks over the whole area, with one panel
// floating on it for whatever is picked. Logic lives in state/team.ts.
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { AGENT_NAMES, AGENTS, type Agent } from "../../lib/agents";
import { cx, reduceMotion } from "../../lib/format";
import { m } from "../../lib/i18n";
import { arriveArea } from "../../lib/morph";
import { chats } from "../../state/chats";
import { getPane } from "../../state/panes";
import {
  addTask,
  approveTeam,
  cancelTeam,
  closeTeam,
  deleteTeam,
  type Run,
  selectMember,
  selectTask,
  type TaskState,
  type Team,
  taskState,
  updateTeam,
  useTeamState,
} from "../../state/team";
import { ProjectMenu } from "../composer/ProjectMenu";
import { Icon } from "../Icon";
import { Pane } from "../Pane";
import { BoardField } from "./BoardField";
import { StatusIcon } from "./StatusIcon";
import { Avatar, ChatPanel, TaskPanel } from "./TeamPanel";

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

function TeamEditor({ team, done }: { team: Team; done: () => void }) {
  const toggle = (a: Agent) =>
    updateTeam(team.id, {
      members: team.members.includes(a) ? team.members.filter((x) => x !== a) : [...team.members, a],
    });
  const pick = (label: string, on: (a: Agent) => boolean, press: (a: Agent) => void, list: readonly Agent[]) => (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of toggles
    <div className="team-chips" role="group" aria-label={m(label)}>
      <span className="team-muted">{m(label)}</span>
      {list.map((a) => (
        <button
          key={a}
          type="button"
          className="team-chip"
          data-agent={a}
          aria-pressed={on(a)}
          onClick={() => press(a)}
        >
          <Icon id={`g-${a}`} />
          {AGENT_NAMES[a]}
        </button>
      ))}
    </div>
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc from any of its fields
    <div
      className="team-editor"
      onKeyDown={(e) => {
        if (e.key === "Escape") done();
      }}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: opened to be typed in
        autoFocus
        className="team-input"
        aria-label={m("Team name")}
        value={team.name}
        onChange={(e) => updateTeam(team.id, { name: e.target.value })}
      />
      {pick(
        "Lead",
        (a) => a === team.lead,
        (a) => updateTeam(team.id, { lead: a }),
        AGENTS,
      )}
      {pick(
        "Members",
        (a) => team.members.includes(a),
        toggle,
        AGENTS.filter((a) => a !== team.lead),
      )}
      <div className="team-editor-end">
        <button className="btn sm link danger" type="button" onClick={() => deleteTeam(team.id)}>
          {m("Delete team")}
        </button>
        <button className="btn sm" type="button" onClick={done}>
          {m("Done")}
        </button>
      </div>
    </div>
  );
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
  const crew: Agent[] = [...new Set([team.lead, ...team.members])];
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
            <Avatar key={a} agent={a} />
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
      {setup && <TeamEditor team={team} done={() => setSetup(false)} />}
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
                      {AGENT_NAMES[task.agent]}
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
