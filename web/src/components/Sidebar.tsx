// The conversation list (Rust writes it, see src/store.rs), search, and the way to Settings.

import { ContextMenu } from "@base-ui/react/context-menu";
import {
  memo,
  type ReactNode,
  type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { isAgent } from "../lib/agents";
import { invoke } from "../lib/api";
import { byFolder, moveProject, orderProjects, RANK, splitConvs } from "../lib/convs";
import { focusIfLost } from "../lib/focus";
import { baseName, composing, cx, fmtShort } from "../lib/format";
import { m, t } from "../lib/i18n";
import { prefs } from "../lib/storage";
import { deleteConv, exportConv, openConv, removeWorktree, syncTitle } from "../state/actions";
import { botOf, bots } from "../state/bots";
import { chats, updateEntry } from "../state/chats";
import { STATE_LABEL, useConvStates } from "../state/convStates";
import { useBranches } from "../state/git";
import { useLayout, useUi } from "../state/hooks";
import { layout, paneOf } from "../state/panes";
import { startChat } from "../state/project";
import { closeTeam } from "../state/team";
import { type Conv, closeSearch, loadConvs, setUnread, toast, ui } from "../state/ui";
import { BotFace } from "./bots/BotFace";
import { BotList } from "./bots/BotList";
import { Fold } from "./Fold";
import { Icon } from "./Icon";
import { Plans } from "./Plans";
import { ProjectTile } from "./ProjectTile";
import { autoSplit, dropConv, dropTarget, Ghost, type Hit, showDrop } from "./Split";
import { TeamList } from "./team/TeamList";

const dayStart = (daysAgo: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
};
function groupOf(ms: number) {
  if (ms >= dayStart(0)) return t.app.today;
  if (ms >= dayStart(1)) return t.app.yesterday;
  if (ms >= dayStart(7)) return t.app.last7;
  return t.app.older;
}

/** The row that takes the place of `id` once it leaves the list, for the focus to go to. */
function nextRow(id: string) {
  const rows = [...document.querySelectorAll<HTMLElement>("#conv-list .conv")].filter((r) => r.checkVisibility());
  const i = rows.findIndex((r) => r.dataset.id === id);
  return (rows[i + 1] ?? rows[i - 1])?.querySelector<HTMLElement>(".conv-main") ?? document.getElementById("new-chat");
}

type RowProps = {
  c: Conv;
  active: boolean;
  /** How long ago it was last used. */
  when: string;
  state: string;
  editing: "rename" | "confirm" | null;
  setEditing: (v: { id: string; kind: "rename" | "confirm" } | null) => void;
  onMenu: (c: Conv) => void;
};

// Memoized: a list re-render (a dot changes) redraws only the rows whose props changed.
const Row = memo(function Row({ c, active, when, state, editing, setEditing, onMenu }: RowProps) {
  const agent = isAgent(c.agent) ? c.agent : "claude";
  const main = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState(c.title);
  const finished = useRef(false);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const dragged = useRef(false); // the click that ends a drag must not also open the row

  const done = (save: boolean) => {
    if (finished.current) return; // Enter removes the input, which blurs it: only the first counts
    finished.current = true;
    const v = value.trim();
    if (save && v && v !== c.title) {
      ui.setState((s) => ({ convs: s.convs.map((x) => (x.id === c.id ? { ...x, title: v } : x)) }));
      for (const p of Object.values(layout.getState().panes)) if (p.openId === c.id) syncTitle(p.key);
      invoke("conv_rename", { id: c.id, title: v }).catch(loadConvs);
    }
    setEditing(null);
    requestAnimationFrame(
      () => document.activeElement === document.body && main.current?.focus({ preventScroll: true }),
    );
  };
  useEffect(() => {
    if (editing === "rename") {
      finished.current = false;
      setValue(c.title);
    }
  }, [editing, c.title]);

  // Drag onto a pane: the edges split, the middle opens it there.
  const down = (e: RPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let active = false;
    let hit: Hit | null = null;
    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        active = true;
        try {
          el.setPointerCapture(ev.pointerId);
        } catch {
          /* the drop layer still takes the pointer */
        }
      }
      setDrag({ x: ev.clientX, y: ev.clientY });
      hit = dropTarget(ev.clientX, ev.clientY);
      showDrop({ hit });
    };
    const end = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      if (!active) return;
      dragged.current = true;
      setTimeout(() => {
        dragged.current = false;
      }, 0); // no click follows a drag that ended off the row
      setDrag(null);
      showDrop(null);
      if (ev.type === "pointerup" && hit) dropConv(c.id, hit);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  const face = useStore(bots, (s) => botOf(s.list, c.id)?.shape);
  const onKey = (e: RKeyboardEvent) => {
    if (e.key === "F2") {
      e.preventDefault();
      setEditing({ id: c.id, kind: "rename" });
    } else if (e.key === "Delete") {
      e.preventDefault();
      setEditing({ id: c.id, kind: "confirm" });
    } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      // Base UI's ContextMenu only listens for the pointer's `contextmenu`: the menu key and
      // Shift+F10 send one from the row's corner, so the same menu opens from the keyboard.
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      e.currentTarget.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 16, clientY: r.bottom }),
      );
      // From the keyboard the first action takes focus, so arrows and Enter work at once.
      requestAnimationFrame(() => document.querySelector<HTMLElement>("#conv-menu .menu-item")?.focus());
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: right click and Esc for the whole row; its buttons are the controls
    <div
      className={cx(
        "conv",
        active && "active",
        editing === "rename" && "renaming",
        editing === "confirm" && "confirming",
      )}
      data-id={c.id}
      data-worktree={c.worktree ? "1" : undefined}
      data-state={state}
      onContextMenu={() => onMenu(c)}
      // Tabbing away withdraws the delete question, like a click elsewhere.
      onBlur={(e) => {
        if (editing === "confirm" && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setEditing(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && editing === "confirm") {
          e.stopPropagation();
          setEditing(null);
          focusIfLost(() => main.current);
        }
      }}
    >
      <button
        className="conv-main"
        type="button"
        ref={main}
        aria-current={active || undefined}
        onPointerDown={down}
        onKeyDown={onKey}
        onClick={(e) => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          closeTeam(); // a chat picked in the list shows in the split, which the team view hides
          // Ctrl+click opens the chat in a new pane, like a link in a new tab.
          if ((e.ctrlKey || e.metaKey) && paneOf(c.id) === null) return autoSplit(c.id);
          openConv(layout.getState().focused, c.id);
        }}
      >
        {face ? <BotFace shape={face} size={16} /> : <Icon id={`g-${agent}`} className="glyph" />}
        <span className="conv-title">{c.title}</span>
        {c.pinned && <Icon id="i-pin" className="conv-pin" />}
        {/* No state, no image: an unnamed role="img" would be read as an empty image. */}
        {STATE_LABEL[state] ? (
          <i className="conv-dot" role="img" data-tip={STATE_LABEL[state]} aria-label={STATE_LABEL[state]} />
        ) : (
          <span className="conv-when">{when}</span>
        )}
      </button>
      <div className="conv-actions">
        <button
          className="icon-btn"
          type="button"
          data-act="rename"
          aria-label={t.app.renameChat}
          onClick={() => setEditing({ id: c.id, kind: "rename" })}
        >
          <Icon id="i-edit" />
        </button>
        <button
          className="icon-btn"
          type="button"
          data-act="delete"
          aria-label={t.app.deleteChat}
          onClick={() => setEditing({ id: c.id, kind: "confirm" })}
        >
          <Icon id="i-trash" />
        </button>
      </div>
      {editing === "confirm" && (
        <div className="conv-confirm">
          <span>{t.app.deleteAsk}</span>
          <button
            className="btn sm danger"
            type="button"
            onClick={() => {
              // This row is about to go: the focus moves to the one that takes its place.
              const next = nextRow(c.id);
              setEditing(null);
              deleteConv(c.id);
              focusIfLost(() => next);
            }}
          >
            {t.app.yes}
          </button>
          <button
            className="btn sm"
            type="button"
            // biome-ignore lint/a11y/noAutofocus: the question takes the focus, as before
            autoFocus
            onClick={() => {
              setEditing(null);
              focusIfLost(() => main.current);
            }}
          >
            {t.app.no}
          </button>
        </div>
      )}
      {editing === "rename" && (
        <input
          className="conv-edit"
          value={value}
          maxLength={120}
          autoComplete="off"
          spellCheck={false}
          aria-label={t.app.newChatName}
          // biome-ignore lint/a11y/noAutofocus: rename starts from the user's own action
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !composing(e)) {
              e.preventDefault();
              done(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              done(false);
            }
          }}
          onBlur={() => done(true)}
        />
      )}
      {drag && <Ghost text={c.title} x={drag.x} y={drag.y} />}
    </div>
  );
});

// Archived chats, folded until opened; the fold is a view preference only.
function ArchivedGroup({ children, holdsActive }: { children: ReactNode; holdsActive: boolean }) {
  const [picked, setOpen] = useState(() => prefs.get("facet.archivedOpen") === "1");
  // The chat on screen is never hidden in a folded group, or it looks like it vanished.
  const open = picked || holdsActive;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
    <div className={cx("conv-group project", !open && "folded")} role="group" aria-label={t.app.archived}>
      <button
        className="project-head"
        type="button"
        aria-expanded={open}
        disabled={holdsActive}
        onClick={() => {
          prefs.set("facet.archivedOpen", picked ? "0" : "1");
          setOpen(!picked);
        }}
      >
        <Icon id="i-archive" className="glyph" />
        <span className="project-name">{t.app.archived}</span>
        <Icon id="i-chevron" className="chev" />
      </button>
      {children}
    </div>
  );
}

// Folded projects, by folder path; the fold is a view preference only. The head drags to reorder
// (Alt+Up/Down from the keyboard); `onMove` gets the target folder and the side it lands on.
function ProjectGroup({
  dir,
  children,
  onMove,
}: {
  dir: string;
  children: ReactNode;
  onMove: (target: string, after: boolean) => void;
}) {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const dragged = useRef(false); // the click that ends a drag must not also fold the group
  const [folded, setFolded] = useState(() => prefs.json<string[]>("facet.projectsFolded", []).includes(dir));
  const name = baseName(dir);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
    <div className={cx("conv-group project", folded && "folded")} role="group" aria-label={name} data-dir={dir}>
      <button
        className="project-head"
        type="button"
        data-tip={dir}
        aria-expanded={!folded}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        onKeyDown={(e) => {
          if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          const heads = [...document.querySelectorAll<HTMLElement>(".conv-group[data-dir]")];
          const i = heads.findIndex((h) => h.dataset.dir === dir);
          const next = heads[e.key === "ArrowUp" ? i - 1 : i + 1]?.dataset.dir;
          if (next) onMove(next, e.key === "ArrowDown");
          // The head stays focused after the list re-renders in the new order.
          const head = e.currentTarget;
          requestAnimationFrame(() => head.isConnected && head.focus());
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const el = e.currentTarget;
          const x0 = e.clientX;
          const y0 = e.clientY;
          let active = false;
          let over: { el: HTMLElement; after: boolean } | null = null;
          const mark = (next: typeof over) => {
            if (over?.el !== next?.el || over?.after !== next?.after) {
              over?.el.removeAttribute("data-drop");
              next?.el.setAttribute("data-drop", next.after ? "after" : "before");
            }
            over = next;
          };
          const move = (ev: PointerEvent) => {
            if (!active) {
              if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
              active = true;
              try {
                el.setPointerCapture(ev.pointerId);
              } catch {
                /* moves still arrive while the pointer stays on the list */
              }
            }
            setDrag({ x: ev.clientX, y: ev.clientY });
            const group = document
              .elementFromPoint(ev.clientX, ev.clientY)
              ?.closest<HTMLElement>(".conv-group[data-dir]");
            if (!group || group.dataset.dir === dir) return mark(null);
            const r = group.getBoundingClientRect();
            mark({ el: group, after: ev.clientY > r.top + r.height / 2 });
          };
          const end = (ev: PointerEvent) => {
            el.removeEventListener("pointermove", move);
            el.removeEventListener("pointerup", end);
            el.removeEventListener("pointercancel", end);
            if (!active) return;
            dragged.current = true;
            setTimeout(() => {
              dragged.current = false;
            }, 0);
            setDrag(null);
            const target = over?.el.dataset.dir;
            const after = over?.after ?? false;
            mark(null);
            if (ev.type === "pointerup" && target) onMove(target, after);
          };
          el.addEventListener("pointermove", move);
          el.addEventListener("pointerup", end);
          el.addEventListener("pointercancel", end);
        }}
        onClick={() => {
          if (dragged.current) return;
          const set = new Set(prefs.json<string[]>("facet.projectsFolded", []));
          if (folded) set.delete(dir);
          else set.add(dir);
          prefs.set("facet.projectsFolded", JSON.stringify([...set]));
          setFolded(!folded);
        }}
      >
        <ProjectTile dir={dir} small />
        <span className="project-name">{name}</span>
        <Icon id="i-chevron" className="chev" />
      </button>
      {children}
      {drag && <Ghost text={name} x={drag.x} y={drag.y} />}
    </div>
  );
}

const FEW = 6;

/** The chats of one working folder under the branch it is on. */
function Branch(props: {
  dir: string;
  branch: string | null;
  list: Conv[];
  states: Map<string, string>;
  focused: number;
  row: (c: Conv) => ReactNode;
}) {
  const { list, states } = props;
  const [all, setAll] = useState(false);
  const wants = (c: Conv) => paneOf(c.id) === props.focused || !!states.get(c.id);
  // The open chat and the ones that want the user are never behind "more".
  const shown = all ? list : list.filter((c, i) => i < FEW || wants(c));
  const more = list.length - shown.length;
  const rows = (
    <div className="tree-rows">
      {shown.map(props.row)}
      {more > 0 && (
        <button className="tree-more" type="button" onClick={() => setAll(true)}>
          {t.app.showMore({ n: more })}
        </button>
      )}
    </div>
  );
  if (!props.branch) return <div className="tree">{rows}</div>; // not a git folder
  return (
    <Fold
      id={props.dir}
      name={props.branch}
      icon="i-branch"
      count={list.length}
      state={RANK.find((s) => list.some((c) => states.get(c.id) === s))}
      held={list.some((c) => paneOf(c.id) === props.focused)}
      className="tree"
    >
      {rows}
    </Fold>
  );
}

function ConvList() {
  const scope = useUi((s) => s.scope);
  const all = useUi((s) => s.convs);
  const list = useStore(bots, (s) => s.list);
  const loaded = useUi((s) => s.convsLoaded);
  const query = useUi((s) => s.query);
  // A bot's runs are reached through the bot; only a search, a pin or the archive shows one here.
  const convs = useMemo(
    () =>
      query
        ? all
        : all.filter((c) => (!scope || c.project === scope) && (c.pinned || c.archived || !botOf(list, c.id))),
    [all, list, query, scope],
  );
  // Which chat each pane shows (for the active row), as a string: the draft and the rest of a pane
  // change on every keystroke and must not re-render the list.
  useLayout((s) =>
    Object.values(s.panes)
      .map((p) => p.openId)
      .join(","),
  );
  const focused = useLayout((s) => s.focused);
  const states = useConvStates();
  const [editing, setEditing] = useState<{ id: string; kind: "rename" | "confirm" } | null>(null);
  const [menuFor, setMenuFor] = useState<Conv | null>(null);
  const menuState = menuFor ? (states.get(menuFor.id) ?? "") : "";
  const order = useUi((s) => s.projectOrder);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 60_000); // "5m" keeps up
    return () => clearInterval(id);
  }, []);
  const { pinned, rest, archived } = splitConvs(convs, query);
  const folders = scope && !query ? byFolder(rest, scope) : null;
  const branches = useBranches(folders?.map((f) => f.dir) ?? []);
  // Tapping elsewhere withdraws the delete question.
  useEffect(() => {
    if (editing?.kind !== "confirm") return;
    const down = (e: PointerEvent) => {
      if (!(e.target as Element).closest(`.conv[data-id="${editing.id}"]`)) setEditing(null);
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [editing]);

  const row = (c: Conv) => (
    <Row
      key={c.id}
      c={c}
      active={paneOf(c.id) === focused}
      when={fmtShort(c.updatedAt)}
      state={states.get(c.id) ?? ""}
      editing={editing?.id === c.id ? editing.kind : null}
      setEditing={setEditing}
      onMenu={setMenuFor}
    />
  );

  // Nothing said before the list is read: "No chats yet" flashed and then became the list.
  if (!loaded) return <div id="conv-list" />;
  // With bots above, their chats are what there is: nothing is missing.
  if (!convs.length && !query && !scope && list.length) return <div id="conv-list" />;
  if (!convs.length) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a labelled list of chat rows, not a form
      <div id="conv-list" role="group" aria-label={m("Chats")}>
        <div className="empty-row">
          <span>{query ? t.app.nothingFound : t.app.noChats}</span>
        </div>
      </div>
    );
  }
  // Código conversations by project folder, most recent project first; the rest by date.
  const byDir = new Map<string, Conv[]>();
  for (const c of rest) if (c.project) byDir.set(c.project, [...(byDir.get(c.project) ?? []), c]);
  const projects = orderProjects([...byDir.keys()], order).map((d) => [d, byDir.get(d) ?? []] as const);
  const moveTo = (dir: string) => (target: string, after: boolean) => {
    const next = moveProject(
      projects.map(([d]) => d),
      dir,
      target,
      after,
    );
    prefs.set("facet.projectOrder", JSON.stringify(next));
    ui.setState({ projectOrder: next });
  };
  const groups: { label: string; list: Conv[] }[] = [];
  for (const c of rest.filter((x) => !x.project)) {
    const g = groupOf(c.updatedAt);
    if (groups.at(-1)?.label !== g) groups.push({ label: g, list: [] });
    groups.at(-1)?.list.push(c);
  }
  return (
    <ContextMenu.Root onOpenChange={(open) => !open && setMenuFor(null)}>
      <ContextMenu.Trigger
        id="conv-list"
        aria-label={m("Chats")}
        onContextMenuCapture={(e) => {
          // The menu's actions are a chat's: on a folder, a label or empty space it would open empty.
          if ((e.target as Element).closest(".conv")) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {pinned.length > 0 && (
          // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
          <div className="conv-group" role="group" aria-label={t.app.pinned}>
            {pinned.map(row)}
          </div>
        )}
        {folders?.map((f) => (
          <Branch
            key={f.dir}
            dir={f.dir}
            branch={branches[f.dir] ?? null}
            list={f.list}
            states={states}
            focused={focused}
            row={row}
          />
        ))}
        {(folders ? [] : projects).map(([dir, list]) => (
          <ProjectGroup key={dir} dir={dir} onMove={moveTo(dir)}>
            {list.map(row)}
          </ProjectGroup>
        ))}
        {groups.map((g) => (
          // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
          <div key={g.label} className="conv-group" role="group" aria-label={g.label}>
            <div className="section-label">{g.label}</div>
            {g.list.map(row)}
          </div>
        ))}
        {archived.length > 0 && (
          <ArchivedGroup holdsActive={archived.some((c) => paneOf(c.id) === focused)}>
            {archived.map(row)}
          </ArchivedGroup>
        )}
      </ContextMenu.Trigger>
      {/* The same actions as the hover buttons, for right click, the menu key and Shift+F10. */}
      <ContextMenu.Portal keepMounted>
        <ContextMenu.Positioner className="bu-pos">
          <ContextMenu.Popup className="menu glass conv-menu" id="conv-menu" aria-label={m("Chat")}>
            {menuFor && (
              <>
                <ContextMenu.Item className="menu-item" onClick={() => setEditing({ id: menuFor.id, kind: "rename" })}>
                  <Icon id="i-edit" />
                  {m("Rename")}
                </ContextMenu.Item>
                {menuState !== "running" && menuState !== "needs" && (
                  <ContextMenu.Item
                    className="menu-item"
                    onClick={() => {
                      if (menuState === "unread") {
                        setUnread(menuFor.id, false);
                        for (const e of Object.values(chats.getState().entries))
                          if (e.id === menuFor.id) updateEntry(e.conv, (x) => ({ ...x, unread: false }));
                      } else setUnread(menuFor.id, true);
                    }}
                  >
                    <Icon id={menuState === "unread" ? "i-read" : "i-unread"} />
                    {menuState === "unread" ? t.app.markRead : t.app.markUnread}
                  </ContextMenu.Item>
                )}
                <ContextMenu.Item
                  className="menu-item"
                  onClick={() => invoke("conv_pin", { id: menuFor.id, on: !menuFor.pinned }).catch(loadConvs)}
                >
                  <Icon id={menuFor.pinned ? "i-unpin" : "i-pin"} />
                  {menuFor.pinned ? t.app.unpin : t.app.pin}
                </ContextMenu.Item>
                <ContextMenu.Item
                  className="menu-item"
                  onClick={() => {
                    const { id, archived } = menuFor;
                    const on = !archived;
                    const next = nextRow(id);
                    invoke("conv_archive", { id, on })
                      .then(() => {
                        if (on) toast(t.app.archivedToast);
                        // The row moves to another group and is drawn anew there, dropping the focus.
                        const at = document.activeElement;
                        if (!at || at === document.body || at.closest(`.conv[data-id="${id}"]`)) next?.focus();
                      })
                      .catch(loadConvs);
                  }}
                >
                  <Icon id={menuFor.archived ? "i-unarchive" : "i-archive"} />
                  {menuFor.archived ? t.app.unarchive : t.app.archive}
                </ContextMenu.Item>
                <ContextMenu.Item className="menu-item" onClick={() => exportConv(menuFor.id)}>
                  <Icon id="i-download" />
                  {m("Export Markdown")}
                </ContextMenu.Item>
                {menuFor.worktree && (
                  <ContextMenu.Item className="menu-item" onClick={() => removeWorktree(menuFor.id)}>
                    <Icon id="i-branch" />
                    {m("Remove worktree")}
                  </ContextMenu.Item>
                )}
                <ContextMenu.Item className="menu-item" onClick={() => setEditing({ id: menuFor.id, kind: "confirm" })}>
                  <Icon id="i-trash" />
                  {m("Delete")}
                </ContextMenu.Item>
              </>
            )}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

function Search() {
  const open = useUi((s) => s.searchOpen);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const [value, setValue] = useState("");
  useEffect(() => {
    if (!open) return setValue("");
    const from = document.activeElement;
    input.current?.focus();
    input.current?.select();
    return () => focusIfLost(() => from);
  }, [open]);
  if (!open) return <div className="sb-search" id="sb-search" hidden />;
  return (
    <div className="sb-search" id="sb-search">
      <input
        ref={input}
        type="text"
        placeholder={m("Search chats…")}
        aria-label={m("Search chats")}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          clearTimeout(timer.current);
          const q = e.target.value.trim();
          timer.current = window.setTimeout(() => {
            ui.setState({ query: q });
            loadConvs();
          }, 150);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          clearTimeout(timer.current);
          closeSearch();
        }}
      />
    </div>
  );
}

const SB_MIN = 200;
const SB_MAX = 420;
const SB_DEFAULT = 264; // the CSS width before any drag
const clampWidth = (px: number) => Math.round(Math.min(SB_MAX, Math.max(SB_MIN, px)));

export function Sidebar({ width, setWidth }: { width: number | null; setWidth: (w: number | null) => void }) {
  const collapsed = useUi((s) => s.collapsed);
  const scope = useUi((s) => s.scope);
  const aside = useRef<HTMLElement>(null);
  // Hiding the sidebar with the focus inside would lose it: the button that brings it back takes it.
  useLayoutEffect(() => {
    if (collapsed && aside.current?.contains(document.activeElement))
      document.getElementById("sidebar-toggle")?.focus();
  }, [collapsed]);

  // Drag the right edge (or arrow keys on the handle), remembered. Mid-drag the width goes straight
  // to the CSS variable, one write per frame: it lives in App's state, and a state update per frame
  // re-rendered every pane, which made the drag stutter. State is set once, on release.
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const app = handle.closest(".app") as HTMLElement;
    app.classList.add("resizing");
    const left = aside.current?.getBoundingClientRect().left ?? 0;
    const frame = { id: 0 };
    let x = e.clientX;
    const move = (ev: PointerEvent) => {
      x = ev.clientX;
      frame.id ||= requestAnimationFrame(() => {
        frame.id = 0;
        document.documentElement.style.setProperty("--sb-w", `${clampWidth(x - left)}px`);
      });
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame.id);
      app.classList.remove("resizing");
      const w = clampWidth(x - left);
      setWidth(w);
      prefs.set("facet.sidebarWidth", String(w));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  };

  return (
    <aside className="sidebar" id="sidebar" ref={aside} inert={collapsed}>
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable separator */}
      <div
        className="sb-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label={m("Resize sidebar")}
        aria-valuenow={width ?? SB_DEFAULT}
        aria-valuemin={SB_MIN}
        aria-valuemax={SB_MAX}
        tabIndex={0}
        onPointerDown={down}
        // Double-click restores the default width.
        onDoubleClick={() => {
          setWidth(null);
          prefs.set("facet.sidebarWidth", "");
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const step = e.shiftKey ? 40 : 16;
          const w = clampWidth((aside.current?.offsetWidth ?? SB_DEFAULT) + (e.key === "ArrowRight" ? step : -step));
          setWidth(w);
          prefs.set("facet.sidebarWidth", String(w));
        }}
      />
      <header className="sb-head">
        {scope && <ProjectTile dir={scope} small />}
        <strong data-tip={scope ?? undefined}>{scope ? baseName(scope) : m("All chats")}</strong>
        {/* It acts on the focused pane. */}
        <button
          className="icon-btn"
          type="button"
          id="new-chat"
          aria-label={t.common.newChat}
          data-tip={`${t.common.newChat} (Ctrl+N)`}
          onClick={() => {
            closeTeam();
            startChat(layout.getState().focused);
          }}
        >
          <Icon id="i-compose" />
        </button>
      </header>
      <Search />
      <div className="sb-scroll">
        <ConvList />
      </div>
      <div className="sb-foot">
        <BotList />
        <TeamList />
      </div>
      <Plans />
    </aside>
  );
}
