// Who a team is: its lead, the companies' agents in it, and the custom Claude agents, which the user
// writes here (src/roles.rs keeps each as one of Claude Code's own agent files).
import { useId, useState } from "react";
import { useStore } from "zustand";
import { AGENT_NAMES, AGENTS, type Agent } from "../../lib/agents";
import { focusIfLost } from "../../lib/focus";
import { composing } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import type { Draft } from "../../lib/team";
import { agents, stateOf } from "../../state/agents";
import type { Project } from "../../state/panes";
import {
  askRole,
  deleteRole,
  deleteTeam,
  openForm,
  saveRole,
  type Team,
  updateTeam,
  useTeamState,
  type Writing,
  write,
} from "../../state/team";
import { toast } from "../../state/ui";
import { Icon } from "../Icon";

const MODELS = ["opus", "sonnet", "haiku", "fable"];

function Chips<T extends string>(p: {
  label: string;
  list: readonly T[];
  on: (x: T) => boolean;
  press: (x: T) => void;
  name: (x: T) => string;
  logo?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of toggles
    <div className="team-chips" role="group" aria-label={p.label}>
      <span className="team-muted">{p.label}</span>
      {p.list.map((x) => (
        <button
          key={x}
          type="button"
          className="team-chip"
          data-agent={p.logo ? x : undefined}
          aria-pressed={p.on(x)}
          onClick={() => p.press(x)}
        >
          {p.logo && <Icon id={`g-${x}`} />}
          {p.name(x)}
        </button>
      ))}
    </div>
  );
}

function AgentForm({ team, writing, names }: { team: Team; writing: Writing; names: string[] }) {
  const { was: role, project, draft: d, ask, asking, before } = writing;
  const claude = useStore(agents, (s) => stateOf(s, "claude") === "ok");
  // Typing after Claude did settles it: "Undo" would take what was typed too.
  const setD = (draft: Draft) => write({ ...writing, draft, before: null });
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const name = d.name.trim().replace(/\s+/g, " ");
  const taken = name !== role?.name && names.includes(name);
  const ready = !!name && !!d.description.trim() && !!d.prompt.trim() && !taken;
  const run = (work: Promise<void>) => {
    setBusy(true);
    work.catch((e) => {
      setBusy(false);
      toast(String(e));
    });
  };
  const fill = () => void askRole(team).catch((e) => toast(String(e)));
  // A full model id written in the file by hand stays among the choices.
  const models = ["", ...MODELS, ...(role?.model && !MODELS.includes(role.model) ? [role.model] : [])];
  return (
    <form
      className="team-agent-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy && !asking) run(saveRole(team, writing));
      }}
    >
      <strong>{role ? m("Edit agent") : m("New agent")}</strong>
      {role?.source === "project" && (
        <p className="team-muted">
          {m("This one is a file of the project: a change is for everyone who works on it.")}
        </p>
      )}
      {claude && (
        <label htmlFor={`${id}a`}>
          {m(role ? "Say what to change and Claude rewrites it" : "Describe it and Claude writes it")}
          <span className="team-ask-row">
            <input
              id={`${id}a`}
              // biome-ignore lint/a11y/noAutofocus: opened to be typed in
              autoFocus={!role}
              className="team-input"
              placeholder={m(
                role ? "Be stricter, never touch tests…" : "A picky reviewer who only cares about accessibility…",
              )}
              readOnly={asking}
              value={ask}
              onChange={(e) => write({ ...writing, ask: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || composing(e)) return;
                e.preventDefault(); // it would save the agent
                fill();
              }}
            />
            <button
              className="btn"
              type="button"
              aria-disabled={asking || !ask.trim()}
              data-tip={m("Uses a little of your Claude plan. Nothing is saved until you save.")}
              onClick={fill}
            >
              {m(asking ? "Writing…" : "Write")}
            </button>
          </span>
        </label>
      )}
      {before && !asking && (
        <p className="team-muted" role="status">
          {m("Claude filled in the form. Read it before saving.")}{" "}
          <button
            className="team-undo"
            type="button"
            onClick={() => {
              write({ ...writing, draft: before, before: null });
              focusIfLost(() => document.getElementById(`${id}a`)); // this button goes away
            }}
          >
            {m("Undo")}
          </button>
        </p>
      )}
      <label htmlFor={`${id}n`}>
        {m("Name")}
        <input
          id={`${id}n`}
          // biome-ignore lint/a11y/noAutofocus: opened to be typed in
          autoFocus={!!role || !claude}
          className="team-input"
          maxLength={60}
          readOnly={asking}
          aria-invalid={taken}
          aria-describedby={taken ? `${id}e` : undefined}
          value={d.name}
          onChange={(e) => setD({ ...d, name: e.target.value })}
        />
      </label>
      {taken && (
        <p id={`${id}e`} className="team-error" role="alert">
          {m("There is already an agent with this name.")}
        </p>
      )}
      <label htmlFor={`${id}d`}>
        {m("When the lead should call it")}
        <input
          id={`${id}d`}
          className="team-input"
          readOnly={asking}
          value={d.description}
          onChange={(e) => setD({ ...d, description: e.target.value })}
        />
      </label>
      <label htmlFor={`${id}p`}>
        {m("Instructions")}
        <textarea
          id={`${id}p`}
          className="team-input"
          rows={7}
          placeholder={m("Who it is, how it works, what it must never do…")}
          readOnly={asking}
          value={d.prompt}
          onChange={(e) => setD({ ...d, prompt: e.target.value })}
        />
      </label>
      <Chips
        label={t.app.model}
        list={models}
        on={(x) => x === (d.model ?? "")}
        press={(x) => setD({ ...d, model: x || null })}
        name={(x) => (x ? (MODELS.includes(x) ? x[0].toUpperCase() + x.slice(1) : x) : m("The one in the chat"))}
      />
      <div className="team-editor-end">
        {role ? (
          <button
            className="btn sm link danger"
            type="button"
            disabled={busy}
            onBlur={() => setSure(false)}
            onClick={() => (sure ? run(deleteRole(team, role, project)) : setSure(true))}
          >
            {m(
              sure
                ? role.source === "project"
                  ? "Delete it from the project?"
                  : "Delete the file for good?"
                : "Delete agent",
            )}
          </button>
        ) : (
          <span />
        )}
        <span>
          <button className="btn sm link" type="button" onClick={() => write(null)}>
            {t.common.cancel}
          </button>
          <button className="btn sm primary" type="submit" aria-disabled={!ready || busy || asking}>
            {t.common.save}
          </button>
        </span>
      </div>
    </form>
  );
}

export function TeamEditor({ team, project, done }: { team: Team; project: Project | null; done: () => void }) {
  const known = useTeamState((s) => s.roles);
  const writing = useTeamState((s) => s.writing);
  const roles = team.roles ?? [];
  const flip = <T extends string>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const toggle = (name: string) => updateTeam(team.id, { roles: flip(roles, name) });
  // Picked in a folder that has its own: they sit this one out, and can be let go here.
  const away = roles.filter((r) => !known.some((k) => k.name === r));
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc from any of its fields
    <div
      className="team-editor"
      onKeyDown={(e) => {
        // Esc in the form would look like losing the text: it has its own Cancel.
        if (e.key === "Escape" && !writing) done();
      }}
    >
      {writing ? (
        <AgentForm key={writing.key} team={team} writing={writing} names={known.map((r) => r.name)} />
      ) : (
        <>
          <input
            // biome-ignore lint/a11y/noAutofocus: opened to be typed in
            autoFocus
            className="team-input"
            aria-label={m("Team name")}
            value={team.name}
            onChange={(e) => updateTeam(team.id, { name: e.target.value })}
          />
          <Chips<Agent>
            label={m("Lead")}
            list={AGENTS}
            on={(a) => a === team.lead}
            press={(a) => updateTeam(team.id, { lead: a })}
            name={(a) => AGENT_NAMES[a]}
            logo
          />
          <Chips<Agent>
            label={m("Members")}
            list={AGENTS}
            on={(a) => team.members.includes(a)}
            press={(a) => updateTeam(team.id, { members: flip(team.members, a) })}
            name={(a) => AGENT_NAMES[a]}
            logo
          />
          {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of toggles */}
          <div className="team-agents" role="group" aria-label={m("Your agents")} data-agent="claude">
            <span className="team-muted">{m("Your agents")}</span>
            {known.map((r) => (
              <div key={r.name} className="team-agent">
                <button
                  type="button"
                  aria-pressed={roles.includes(r.name)}
                  data-tip={r.description.slice(0, 220)}
                  onClick={() => toggle(r.name)}
                >
                  <Icon id="g-claude" />
                  <span>{r.name}</span>
                  <small>{r.source === "project" ? m("this project") : r.description}</small>
                  <Icon id="i-check" className="tick" />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`${m("Edit agent")}: ${r.name}`}
                  data-tip={m("Edit agent")}
                  onClick={() => openForm(r, project)}
                >
                  <Icon id="i-edit" />
                </button>
              </div>
            ))}
            {away.map((name) => (
              <div key={name} className="team-agent away">
                <button
                  type="button"
                  aria-pressed={true}
                  data-tip={m("Click to remove it from the team")}
                  onClick={() => toggle(name)}
                >
                  <Icon id="g-claude" />
                  <span>{name}</span>
                  <small>{m("not in this folder")}</small>
                  <Icon id="i-check" className="tick" />
                </button>
              </div>
            ))}
            {!known.length && (
              <p className="team-muted">{m("Write your own Claude agents: a name, instructions, and a model.")}</p>
            )}
            <button className="team-add" type="button" onClick={() => openForm(null, project)}>
              <Icon id="i-plus" />
              {m("New agent")}
            </button>
          </div>
          <div className="team-editor-end">
            <button className="btn sm link danger" type="button" onClick={() => deleteTeam(team.id)}>
              {m("Delete team")}
            </button>
            <button className="btn sm" type="button" onClick={done}>
              {m("Done")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
