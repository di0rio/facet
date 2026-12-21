// Under an empty chat's composer: the chats worth picking up, the ones waiting for the user first.
// In Code mode, only the chosen folder's, with what is still uncommitted in it.
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { isAgent } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { resumable } from "../../lib/convs";
import { baseName, fmtAgo } from "../../lib/format";
import { m } from "../../lib/i18n";
import { openConv } from "../../state/actions";
import { botOf, bots } from "../../state/bots";
import { STATE_LABEL, useConvStates } from "../../state/convStates";
import { useLayout, usePane, useUi } from "../../state/hooks";
import { setPane } from "../../state/panes";
import { BotFace } from "../bots/BotFace";
import { Icon } from "../Icon";

export function Resume({ paneKey }: { paneKey: number }) {
  const project = usePane(paneKey, (p) => (p.mode === "code" ? (p.project?.path ?? null) : null));
  const convs = useUi((s) => s.convs);
  const list = useStore(bots, (s) => s.list);
  const states = useConvStates();
  // Already in a pane: picking it here would only move the focus there.
  const shown = useLayout((s) =>
    Object.values(s.panes)
      .map((p) => p.openId)
      .join(","),
  ).split(",");
  const rows = resumable(
    // Of a bot, only its latest run.
    convs.filter((c) => !shown.includes(c.id) && (botOf(list, c.id)?.runs[0] ?? c.id) === c.id),
    states,
    project,
    4,
  );
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 60_000); // "5 min. ago" keeps up
    return () => clearInterval(id);
  }, []);
  const changed = useChangedFiles(project);
  if (!rows.length && !changed) return null;

  return (
    <div className="resume">
      {changed > 0 && (
        <button
          className="nav-row"
          type="button"
          onClick={() => setPane(paneKey, { dockWanted: true, dockTab: "changes" })}
        >
          <Icon id="i-branch" className="glyph" />
          <span className="conv-title">{m("Changes")}</span>
          <span className="resume-meta">{changed}</span>
        </button>
      )}
      {rows.map((c) => {
        const state = states.get(c.id) ?? "";
        const bot = botOf(list, c.id);
        return (
          <button key={c.id} className="nav-row" type="button" onClick={() => openConv(paneKey, c.id)}>
            {bot ? (
              <BotFace shape={bot.shape} size={16} />
            ) : (
              <Icon id={`g-${isAgent(c.agent) ? c.agent : "claude"}`} className="glyph" />
            )}
            <span className="conv-title">{c.title}</span>
            {c.project && !project && <span className="resume-meta">{baseName(c.project)}</span>}
            <span className="resume-meta" data-state={state}>
              {STATE_LABEL[state] ?? fmtAgo(c.updatedAt)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function useChangedFiles(dir: string | null) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let last = 0; // only the newest read counts: focus can start one before another ends
    setN(0);
    const read = () => {
      if (!dir) return;
      const seq = ++last;
      // Not a git repository, or not a trusted folder yet: nothing to say about it.
      invoke<unknown[]>("ws_status", { dir }).then(
        (list) => seq === last && setN(list.length),
        () => seq === last && setN(0),
      );
    };
    read();
    addEventListener("focus", read); // edits made outside the app
    return () => {
      last = -1;
      removeEventListener("focus", read);
    };
  }, [dir]);
  return n;
}
