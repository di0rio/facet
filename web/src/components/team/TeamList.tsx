// The saved teams, in the sidebar under the chats: a click opens one in place of the split.
import { AGENT_NAMES } from "../../lib/agents";
import { cx } from "../../lib/format";
import { m } from "../../lib/i18n";
import { useUi } from "../../state/hooks";
import { newTeam, openTeam, running, useTeamState } from "../../state/team";
import { Fold } from "../Fold";
import { Icon } from "../Icon";

export function TeamList() {
  const teams = useTeamState((s) => s.teams);
  const open = useTeamState((s) => s.open);
  const runs = useTeamState((s) => s.runs);
  const query = useUi((s) => s.query);
  if (query) return null; // a search looks through the chats
  return (
    <Fold
      id="teams"
      name={m("Teams")}
      count={teams.length}
      state={teams.some((t) => running(runs[t.id])) ? "running" : undefined}
      held={teams.some((t) => t.id === open)}
      action={
        <button
          className="icon-btn"
          type="button"
          aria-label={m("New team")}
          data-tip={m("New team")}
          onClick={() => newTeam(`${m("Team")} ${teams.length + 1}`)}
        >
          <Icon id="i-plus" />
        </button>
      }
    >
      {teams.map((t) => (
        <button
          key={t.id}
          type="button"
          className={cx("conv team-row", open === t.id && "active")}
          data-state={running(runs[t.id]) ? "running" : undefined}
          title={[t.lead, ...t.members].map((a) => AGENT_NAMES[a]).join(", ")}
          onClick={() => openTeam(t.id)}
        >
          <span className="team-row-name">{t.name}</span>
          <span className="team-dots">
            {[t.lead, ...t.members.filter((a) => a !== t.lead)].map((a) => (
              <i key={a} data-agent={a} />
            ))}
          </span>
          {/* The same dot a chat shows while it answers. */}
          <span className="conv-dot" />
        </button>
      ))}
    </Fold>
  );
}
