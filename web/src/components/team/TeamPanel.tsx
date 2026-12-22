// What floats over the right of the board: a task of the plan to edit, or a member's chat.
import { type ReactNode, useEffect, useRef } from "react";
import { AGENT_NAMES, type Agent } from "../../lib/agents";
import { m } from "../../lib/i18n";
import type { Task } from "../../lib/team";
import { getEntry } from "../../state/chats";
import { getPane } from "../../state/panes";
import { editTask, members, removeTask, selectMember, type Team } from "../../state/team";
import { Icon } from "../Icon";
import { Pane } from "../Pane";

export const Avatar = ({ agent }: { agent: Agent }) => (
  <span className="team-avatar" data-agent={agent} data-tip={AGENT_NAMES[agent]}>
    <Icon id={`g-${agent}`} />
  </span>
);

type Opened = { agent: Agent; title: string /** What opened it. */; back: string };

function Shell({ agent, title, back, children }: Opened & { children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    // Back to what opened it, looked up then: its card may have changed lanes. Unless another panel
    // took its place, or the user is elsewhere already.
    return () => {
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        document.querySelector<HTMLElement>(back)?.focus({ preventScroll: true });
      });
    };
  }, [back]);
  return (
    <aside
      ref={box}
      className="team-panel"
      data-agent={agent}
      aria-label={title}
      tabIndex={-1}
      onKeyDown={(e) => {
        // Menus opened from here are drawn elsewhere and have an Esc of their own.
        if (e.key !== "Escape" || e.defaultPrevented || !box.current?.contains(e.target as Node)) return;
        const key = Number(box.current.querySelector<HTMLElement>(".pane")?.dataset.key ?? -1);
        if (getEntry(getPane(key)?.conv ?? -1)?.busy) return; // there it stops the reply
        selectMember(null);
      }}
    >
      <header className="team-panel-head">
        <Avatar agent={agent} />
        <strong>{title}</strong>
        <button className="icon-btn" type="button" aria-label={m("Close")} onClick={() => selectMember(null)}>
          <Icon id="w-close" />
        </button>
      </header>
      {children}
    </aside>
  );
}

export const ChatPanel = ({ paneKey, ...opened }: Opened & { paneKey: number }) => (
  <Shell {...opened}>
    <div className="split team-chat">
      <Pane key={paneKey} paneKey={paneKey} />
    </div>
  </Shell>
);

export function TaskPanel({ team, i, task }: { team: Team; i: number; task: Task }) {
  // The plan's own pick stays listed even when that agent is logged out, or none would be marked.
  const choices = [...new Set([task.agent, ...members(team)])];
  return (
    <Shell agent={task.agent} title={task.title || m("Instructions")} back={`.team-card[data-task="${i}"]`}>
      <div className="team-form">
        <input
          className="team-input"
          aria-label={m("Title")}
          placeholder={m("Title")}
          value={task.title}
          onChange={(e) => editTask(team.id, i, { title: e.target.value })}
        />
        {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of toggles */}
        <div className="team-chips" role="group" aria-label={m("Agent")}>
          {choices.map((a) => (
            <button
              key={a}
              type="button"
              className="team-chip"
              data-agent={a}
              aria-pressed={a === task.agent}
              onClick={() => editTask(team.id, i, { agent: a })}
            >
              <Icon id={`g-${a}`} />
              {AGENT_NAMES[a]}
            </button>
          ))}
        </div>
        <textarea
          className="team-input"
          aria-label={m("Instructions")}
          placeholder={m("Instructions")}
          value={task.prompt}
          onChange={(e) => editTask(team.id, i, { prompt: e.target.value })}
        />
        <button className="btn link danger" type="button" onClick={() => removeTask(team.id, i)}>
          <Icon id="i-trash" />
          {m("Remove")}
        </button>
      </div>
    </Shell>
  );
}
