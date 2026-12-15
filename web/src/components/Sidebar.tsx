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
import { moveProject, orderProjects, splitConvs } from "../lib/convs";
import { focusIfLost } from "../lib/focus";
import { composing, cx } from "../lib/format";
import { m, t } from "../lib/i18n";
import { prefs } from "../lib/storage";
import { deleteConv, exportConv, newChat, openConv, removeWorktree, syncTitle } from "../state/actions";
import { chats, updateEntry } from "../state/chats";
import { useLayout, useUi } from "../state/hooks";
import { layout, paneOf } from "../state/panes";
import { type Conv, closeSearch, loadConvs, setUnread, toast, ui } from "../state/ui";
import { Icon } from "./Icon";
import { autoSplit, dropConv, dropTarget, Ghost, type Hit, showDrop } from "./Split";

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

const STATE_TIP: Record<string, string> = {
  running: t.app.replying,
  unread: t.app.replyReady,
  needs: t.app.needsPermission,
};

/** What every conversation is doing, for the dots: a running turn, a question, an unread reply.
 * Read as strings, not as the stores' objects: every keystroke rewrites the panes and every
 * streamed frame the chats, and the whole list re-rendered on each (4 ms a key with 20 chats). Now
 * it renders only when a dot actually changes. */
function useConvStates() {
  const shown = useLayout((s) =>
    Object.values(s.panes)
      .map((p) => p.conv)
      .join(","),
  );
  const openIds = useLayout((s) =>
    Object.values(s.panes)
      .map((p) => p.openId)
      .join(","),
  );
  const marked = useUi((s) => s.markedUnread);
  const states = useStore(chats, (s) => {
    const open = new Set(shown.split(",").map(Number));
    let out = "";
    for (const e of Object.values(s.entries)) {
      if (!e.id) continue;
      const needs = e.items.some((it) => it.k === "perm" && !it.settled);
      // Background subagents keep working after the turn ends.
      const running = e.busy || e.items.some((it) => it.k === "agent" && it.status === "running");
      const state = needs ? "needs" : running ? "running" : !open.has(e.conv) && e.unread ? "unread" : "";
      if (state) out += `${e.id}=${state};`;
    }
    return out;
  });
  return useMemo(() => {
    const map = new Map(
      states
        .split(";")
        .filter(Boolean)
        .map((kv) => kv.split("=") as [string, string]),
    );
    // A hand-made mark only shows while the chat is not on screen, like a real unread reply.
    const onScreen = new Set(openIds.split(","));
    for (const id of marked) if (!map.has(id) && !onScreen.has(id)) map.set(id, "unread");
    return map;
  }, [states, marked, openIds]);
}

/** The row that takes the place of `id` once it leaves the list, for the focus to go to. */
function nextRow(id: string) {
  const rows = [...document.querySelectorAll<HTMLElement>("#conv-list .conv")].filter((r) => r.checkVisibility());
  const i = rows.findIndex((r) => r.dataset.id === id);
  return (rows[i + 1] ?? rows[i - 1])?.querySelector<HTMLElement>(".conv-main") ?? document.getElementById("new-chat");
}

type RowProps = {
  c: Conv;
  enter: boolean;
  active: boolean;
  state: string;
  editing: "rename" | "confirm" | null;
  setEditing: (v: { id: string; kind: "rename" | "confirm" } | null) => void;
  onMenu: (c: Conv) => void;
};

// Memoized: a list re-render (a dot changes) redraws only the rows whose props changed.
const Row = memo(function Row({ c, enter, active, state, editing, setEditing, onMenu }: RowProps) {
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
        enter && "enter",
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
          // Ctrl+click opens the chat in a new pane, like a link in a new tab.
          if ((e.ctrlKey || e.metaKey) && paneOf(c.id) === null) return autoSplit(c.id);
          openConv(layout.getState().focused, c.id);
        }}
      >
        <Icon id={`g-${agent}`} className="glyph" />
        <span className="conv-title">{c.title}</span>
        {/* No state, no image: an unnamed role="img" would be read as an empty image. */}
        {STATE_TIP[state] ? (
          <i className="conv-dot" role="img" data-tip={STATE_TIP[state]} aria-label={STATE_TIP[state]} />
        ) : (
          <i className="conv-dot" aria-hidden="true" />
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
function ArchivedGroup({ children, count, holdsActive }: { children: ReactNode; count: number; holdsActive: boolean }) {
  const [picked, setOpen] = useState(() => prefs.get("facet.archivedOpen") === "1");
  // The chat on screen is never hidden in a folded group, or it looks like it vanished.
  const open = picked || holdsActive;
  const [unfolding, setUnfolding] = useState(false);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
    <div
      className={cx("conv-group project", !open && "folded", unfolding && "unfolding")}
      role="group"
      aria-label={t.app.archived}
    >
      <button
        className="project-head"
        type="button"
        aria-expanded={open}
        disabled={holdsActive}
        onClick={() => {
          prefs.set("facet.archivedOpen", picked ? "0" : "1");
          setOpen(!picked);
          setUnfolding(!picked);
        }}
      >
        <Icon id="i-archive" className="glyph" />
        <span className="project-name">{t.app.archived}</span>
        <span className="project-count">{count}</span>
        <Icon id="i-chevron" className="chev" />
      </button>
      {children}
    </div>
  );
}

const ORDER_KEY = "facet.projectOrder";

// Folded projects, by folder path; the fold is a view preference only. The head drags to reorder
// (Alt+Up/Down from the keyboard); `onMove` gets the target folder and the side it lands on.
function ProjectGroup({
  dir,
  children,
  count,
  onMove,
}: {
  dir: string;
  children: ReactNode;
  count: number;
  onMove: (target: string, after: boolean) => void;
}) {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const dragged = useRef(false); // the click that ends a drag must not also fold the group
  const [folded, setFolded] = useState(() => prefs.json<string[]>("facet.projectsFolded", []).includes(dir));
  // Only an unfold the user asked for animates: the list at startup appears at once.
  const [unfolding, setUnfolding] = useState(false);
  const name =
    dir
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .pop() || dir;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
    <div
      className={cx("conv-group project", folded && "folded", unfolding && "unfolding")}
      role="group"
      aria-label={name}
      data-dir={dir}
    >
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
          setUnfolding(folded);
        }}
      >
        <Icon id="i-folder" className="glyph" />
        <span className="project-name">{name}</span>
        <span className="project-count">{count}</span>
        <Icon id="i-chevron" className="chev" />
      </button>
      {children}
      {drag && <Ghost text={name} x={drag.x} y={drag.y} />}
    </div>
  );
}

// A row is new to its place when it was just created or just pinned, unpinned, archived or brought
// back: it then rises in where it landed instead of jumping there.
const placeOf = (c: Conv) => `${c.id}:${c.pinned ? 1 : 0}:${c.archived ? 1 : 0}`;

function ConvList() {
  const convs = useUi((s) => s.convs);
  const loaded = useUi((s) => s.convsLoaded);
  const query = useUi((s) => s.query);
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
  const [order, setOrder] = useState(() => prefs.json<string[]>(ORDER_KEY, []));
  // Ids already shown, so only new rows animate in (null: first load, no motion).
  const known = useRef<Set<string> | null>(null);
  const seen = known.current;
  useEffect(() => {
    if (!loaded) return;
    known.current ??= new Set();
    for (const c of convs) known.current.add(placeOf(c));
  }, [convs, loaded]);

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
      enter={seen !== null && !seen.has(placeOf(c))}
      active={paneOf(c.id) === focused}
      state={states.get(c.id) ?? ""}
      editing={editing?.id === c.id ? editing.kind : null}
      setEditing={setEditing}
      onMenu={setMenuFor}
    />
  );

  // Nothing said before the list is read: "No chats yet" flashed and then became the list.
  if (!loaded) return <div id="conv-list" />;
  if (!convs.length) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: a labelled list of chat rows, not a form
      <div id="conv-list" role="group" aria-label={m("Chats")}>
        <div className="empty-row">
          <Icon id="i-chat" />
          <span>{query ? t.app.nothingFound : t.app.noChats}</span>
        </div>
      </div>
    );
  }
  // Código conversations by project folder, most recent project first; the rest by date.
  const { pinned, rest, archived } = splitConvs(convs, query);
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
    prefs.set(ORDER_KEY, JSON.stringify(next));
    setOrder(next);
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
            <div className="section-label">{t.app.pinned}</div>
            {pinned.map(row)}
          </div>
        )}
        {projects.length > 0 && <div className="section-label">{t.app.projects}</div>}
        {[...projects].map(([dir, list]) => (
          <ProjectGroup key={dir} dir={dir} count={list.length} onMove={moveTo(dir)}>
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
          <ArchivedGroup count={archived.length} holdsActive={archived.some((c) => paneOf(c.id) === focused)}>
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
  const settings = useUi((s) => s.settings);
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
    const left = app.getBoundingClientRect().left;
    const frame = { id: 0 };
    let x = e.clientX;
    const move = (ev: PointerEvent) => {
      x = ev.clientX;
      frame.id ||= requestAnimationFrame(() => {
        frame.id = 0;
        app.style.setProperty("--sb-w", `${clampWidth(x - left)}px`);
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
      {/* "New chat" acts on the focused pane. */}
      <button className="nav-row" type="button" id="new-chat" onClick={() => newChat(layout.getState().focused)}>
        <Icon id="i-compose" />
        <span>{t.common.newChat}</span>
      </button>
      <Search />
      <div className="sb-scroll">
        <ConvList />
      </div>
      <button
        className="nav-row"
        type="button"
        id="open-settings"
        aria-expanded={settings}
        onClick={() => ui.setState({ settings: !settings })}
      >
        <Icon id="i-settings" />
        <span>{t.common.settings}</span>
      </button>
    </aside>
  );
}
