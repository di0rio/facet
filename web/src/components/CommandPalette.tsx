// Chats, projects and every app action in one list (Ctrl+K; Ctrl+Shift+P for the actions alone). It
// opens, moves and closes without motion: it comes from the keyboard, many times a day.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isAgent } from "../lib/agents";
import { invoke } from "../lib/api";
import { type Command, filterCommands } from "../lib/commands";
import { orderProjects, resumable } from "../lib/convs";
import { wrapTab } from "../lib/focus";
import { baseName, composing, fmtShort } from "../lib/format";
import { m, t } from "../lib/i18n";
import { openConv } from "../state/actions";
import { botOf, bots } from "../state/bots";
import { STATE_LABEL, useConvStates } from "../state/convStates";
import { useUi } from "../state/hooks";
import { layout, paneOf } from "../state/panes";
import { setScope } from "../state/project";
import { closeTeam } from "../state/team";
import { type Conv, setCollapsed, ui } from "../state/ui";
import { BotFace } from "./bots/BotFace";
import { Icon } from "./Icon";
import { ProjectTile } from "./ProjectTile";
import { autoSplit } from "./Split";

const CHATS = 6;
const close = () => ui.setState({ palette: null });

export function CommandPalette({ commands }: { commands: () => Command[] }) {
  const open = useUi((s) => s.palette);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    // A click on the backdrop closes it; Esc already does from the keyboard
    <dialog
      ref={dialog}
      className="palette"
      aria-label={t.palette.label}
      onKeyDown={wrapTab}
      onClose={close}
      onClick={(e) => e.target === dialog.current && close()}
    >
      {open && <Palette key={open} commands={commands} chats={open === "all"} />}
    </dialog>
  );
}

function Palette({ commands, chats }: { commands: () => Command[]; chats: boolean }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // As they were when it opened: a chat that ends meanwhile must not move the row under Enter. The
  // commands too, since which ones apply depends on the focused pane.
  const now = useConvStates();
  const [states] = useState(now);
  const [{ convs, projects, projectOrder: order }] = useState(ui.getState);
  const [{ list: botList }] = useState(bots.getState);
  const [all] = useState(commands);
  const [here] = useState(() => layout.getState().panes[layout.getState().focused]?.openId);
  const q = query.trim();

  // `autoFocus` runs while the dialog is still closed, and a closed one takes no focus.
  useLayoutEffect(() => {
    requestAnimationFrame(() => input.current?.focus());
  }, []);

  // What was said in the chats is searched by the backend; the titles are here already. It goes last
  // in the list, so arriving late it moves nothing.
  const [said, setSaid] = useState<{ q: string; found: Conv[] }>({ q: "", found: [] });
  useEffect(() => {
    if (!chats || q.length < 2) return;
    let live = true;
    const id = setTimeout(() => {
      invoke<Conv[]>("conv_list", { query: q }).then(
        (found) => live && setSaid({ q, found }),
        () => {},
      );
    }, 120);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [q, chats]);

  const groups = useMemo(() => {
    const chat = (c: Conv): Command => {
      const bot = botOf(botList, c.id);
      const state = states.get(c.id) ?? "";
      return {
        id: `chat-${c.id}`,
        label: c.title,
        meta: c.project ? baseName(c.project) : undefined,
        when: STATE_LABEL[state] ?? fmtShort(c.updatedAt),
        needs: state === "needs",
        icon: bot ? (
          <BotFace shape={bot.shape} size={16} />
        ) : (
          <Icon id={`g-${isAgent(c.agent) ? c.agent : "claude"}`} className="glyph" />
        ),
        run: () => {
          closeTeam();
          openConv(layout.getState().focused, c.id);
        },
        beside: () => {
          closeTeam();
          // Already in a pane: that one comes forward.
          if (paneOf(c.id) === null) autoSplit(c.id);
          else openConv(layout.getState().focused, c.id);
        },
      };
    };
    const project = (dir: string): Command => ({
      id: `project-${dir}`,
      label: baseName(dir),
      icon: <ProjectTile dir={dir} small />,
      run: () => {
        setScope(dir);
        setCollapsed(false);
      },
    });
    // Nothing typed: what is worth picking up, so Enter goes back to the chat before this one. Of a bot,
    // only its latest run.
    const titled = q
      ? filterCommands(convs.map(chat), q).slice(0, CHATS)
      : resumable(
          convs.filter((c) => c.id !== here && (botOf(botList, c.id)?.runs[0] ?? c.id) === c.id),
          states,
          null,
          CHATS - 1,
        ).map(chat);
    // Not the answer to what was typed before.
    const inside = said.q === q ? said.found.map(chat) : [];
    const byTitle = new Set(filterCommands(inside, q));
    return [
      ...(chats
        ? [
            { name: m("Chats"), rows: titled },
            { name: m("Projects"), rows: filterCommands(orderProjects(projects, order).map(project), q) },
          ]
        : []),
      { name: t.palette.label, rows: filterCommands(all, q) },
      {
        name: t.palette.said,
        rows: inside.filter((c) => !byTitle.has(c)).slice(0, CHATS),
      },
    ].filter((g) => g.rows.length);
  }, [q, chats, convs, projects, order, botList, states, said, all, here]);
  const rows = groups.flatMap((g) => g.rows);
  const sel = Math.min(at, Math.max(0, rows.length - 1));

  useLayoutEffect(() => {
    // The first row brings its group's name along.
    if (sel === 0) list.current?.scrollTo(0, 0);
    else list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const run = (c: Command | undefined, beside = false) => {
    if (!c) return;
    close();
    // After the dialog gives the focus back, so a command that focuses something keeps it.
    requestAnimationFrame((beside && c.beside) || c.run);
  };

  let i = -1;
  return (
    <>
      <div className="palette-top">
        <Icon id="i-search" />
        <input
          ref={input}
          value={query}
          placeholder={chats ? t.palette.search : t.palette.placeholder}
          aria-label={chats ? t.palette.search : t.palette.placeholder}
          aria-controls="palette-list"
          aria-activedescendant={rows.length ? `palette-${sel}` : undefined}
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (rows.length) setAt((sel + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
            } else if (e.key === "Enter" && !composing(e)) {
              e.preventDefault();
              run(rows[sel], e.ctrlKey || e.metaKey);
            }
          }}
        />
      </div>
      <div className="palette-list" id="palette-list" role="listbox" aria-label={t.palette.label} ref={list}>
        {groups.map((g) => (
          // biome-ignore lint/a11y/useSemanticElements: a named group of options, not a form
          <div key={g.name} role="group" aria-label={g.name}>
            <div className="palette-name" aria-hidden="true">
              {g.name}
            </div>
            {g.rows.map((c) => {
              const n = ++i;
              return (
                <div
                  key={c.id}
                  id={`palette-${n}`}
                  data-i={n}
                  role="option"
                  tabIndex={-1}
                  aria-selected={n === sel}
                  className="palette-item"
                  // Not on enter: a list scrolled by the arrows passes under a pointer that did not move.
                  onPointerMove={() => n !== sel && setAt(n)}
                  onClick={(e) => run(c, e.ctrlKey || e.metaKey)}
                  onKeyDown={() => {}}
                >
                  {c.icon}
                  <span className="palette-label">{c.label}</span>
                  {c.meta && <small>{c.meta}</small>}
                  {c.when && (
                    <small className="palette-when" data-needs={c.needs || undefined}>
                      {c.when}
                    </small>
                  )}
                  {c.keys && <kbd>{c.keys}</kbd>}
                </div>
              );
            })}
          </div>
        ))}
        {!rows.length && <div className="palette-empty">{chats ? t.app.nothingFound : t.palette.none}</div>}
      </div>
      <div className="palette-foot" aria-hidden="true">
        {rows.length > 0 && (
          <span>
            <kbd>Enter</kbd> {t.palette.open}
          </span>
        )}
        {rows[sel]?.beside && (
          <span>
            <kbd>Ctrl Enter</kbd> {t.palette.beside}
          </span>
        )}
      </div>
    </>
  );
}
