// The window's edge: every chat, then one tile per project folder. A tile narrows the sidebar to its
// project and says when one of its chats is working or waiting.
import { useEffect, useRef } from "react";
import { orderProjects, RANK } from "../lib/convs";
import { baseName, cx } from "../lib/format";
import { m, t } from "../lib/i18n";
import { STATE_LABEL, useConvStates } from "../state/convStates";
import { useLayout, useUi } from "../state/hooks";
import { layout } from "../state/panes";
import { addProject, setScope } from "../state/project";
import { closeSearch, setCollapsed, ui } from "../state/ui";
import { Icon } from "./Icon";
import { loadSettings } from "./Pane";
import { ProjectTile } from "./ProjectTile";

const show = (scope: string | null) => {
  closeSearch(); // a search looks through every project
  setScope(scope);
  if (ui.getState().collapsed) setCollapsed(false);
};

export function Rail() {
  const scope = useUi((s) => s.scope);
  const recent = useUi((s) => s.projects);
  const order = useUi((s) => s.projectOrder);
  const convs = useUi((s) => s.convs);
  const settings = useUi((s) => s.settings);
  const states = useConvStates();
  const openId = useLayout((s) => s.panes[s.focused]?.openId ?? null);

  // Going to a chat of another project (a search, a pane, a bot) takes the sidebar there too, or the
  // open chat would be missing from it.
  const open = convs.find((c) => c.id === openId);
  const openProject = open && (open.project ?? null);
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (!openId) followed.current = null;
    // Once per chat: a search that hides it and brings it back must not undo the tile just picked.
    if (openProject === undefined || followed.current === openId) return;
    followed.current = openId;
    if (scope !== null && openProject !== scope) setScope(openProject);
  }, [openId, openProject, scope]);

  // A folder just opened has no chat yet.
  const known = scope && !recent.includes(scope) ? [scope, ...recent] : recent;
  const state = new Map<string, string>();
  for (const c of convs) {
    const s = states.get(c.id);
    if (!s) continue;
    const at = c.project ?? ""; // a chat with no folder is only in "All chats"
    const had = state.get(at);
    if (!had || RANK.indexOf(s) < RANK.indexOf(had)) state.set(at, s);
  }
  const loose = state.get("") ?? "";

  return (
    <nav className="rail" aria-label={m("Projects")}>
      <button
        className="rail-btn"
        type="button"
        aria-pressed={scope === null}
        aria-label={STATE_LABEL[loose] ? `${m("All chats")}, ${STATE_LABEL[loose]}` : m("All chats")}
        data-state={loose || undefined}
        data-tip={m("All chats")}
        onClick={() => show(null)}
      >
        <svg className="rail-mark" aria-hidden="true">
          <use href="#facet" />
        </svg>
        <i className="conv-dot" aria-hidden="true" />
      </button>
      <div className="rail-list">
        {orderProjects(known, order).map((dir) => {
          const s = state.get(dir) ?? "";
          const name = baseName(dir);
          return (
            <button
              key={dir}
              className="rail-btn"
              type="button"
              aria-pressed={scope === dir}
              aria-label={STATE_LABEL[s] ? `${name}, ${STATE_LABEL[s]}` : name}
              data-tip={name}
              data-state={s || undefined}
              onClick={() => show(dir)}
            >
              <ProjectTile dir={dir} />
              <i className="conv-dot" aria-hidden="true" />
            </button>
          );
        })}
        <button
          className="rail-btn"
          type="button"
          aria-label={m("Open a project folder")}
          data-tip={m("Open a project folder")}
          onClick={() => addProject(layout.getState().focused)}
        >
          <Icon id="i-plus" />
        </button>
      </div>
      <button
        className={cx("rail-btn", settings && "on")}
        type="button"
        id="open-settings"
        aria-expanded={settings}
        aria-label={t.common.settings}
        data-tip={`${t.common.settings} (Ctrl+,)`}
        onPointerEnter={() => loadSettings().catch(() => {})}
        onFocus={() => loadSettings().catch(() => {})}
        onClick={() => ui.setState({ settings: !settings })}
      >
        <Icon id="i-settings" />
      </button>
    </nav>
  );
}
