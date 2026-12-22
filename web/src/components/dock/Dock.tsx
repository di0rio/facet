// Right panel of a pane: the project's files, what changed in them (src/workspace.rs) and the
// terminal. It never talks to a model; a diff line's comment goes into the draft for the user to send.
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  type PointerEvent as RPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { invoke } from "../../lib/api";
import { diffLines, lineComment } from "../../lib/diff";
import { focusIfLost, paneHome } from "../../lib/focus";
import { cx } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { highlightDiff, loadHighlight } from "../../lib/markdown";
import { prefs } from "../../lib/storage";
import {
  addTab,
  closeTab,
  deadShells,
  fitShell,
  focusShell,
  hideShells,
  loadTerminals,
  pickTab,
  shellKey,
  showShell,
  tabSet,
  termSets,
} from "../../lib/terminals";
import { forgetFiles, rankFiles, workspaceFiles } from "../../lib/workspace";
import { addMention } from "../../state/attach";
import { usePane } from "../../state/hooks";
import { type DockTab, getPane, setPane } from "../../state/panes";
import { signal, useSignal } from "../../state/signals";
import { toast } from "../../state/ui";
import { Icon } from "../Icon";
import { Ship } from "./Ship";

export const preloadTerm = () => {
  loadTerminals().catch(() => {}); // opening the tab tries again
};

export function toggleDock(paneKey: number) {
  const p = getPane(paneKey);
  if (!p) return;
  if (paneKey === 0) prefs.set("facet.dock", p.dockWanted ? "closed" : "open"); // what the next launch opens
  setPane(paneKey, { dockWanted: !p.dockWanted, botPanel: false });
}

/** Ctrl+`: opens the terminal, or closes the panel when the terminal is what it shows. */
export function toggleTerminal(paneKey: number) {
  const p = getPane(paneKey);
  if (!p) return;
  const wanted = !(p.dockWanted && p.dockTab === "term");
  if (paneKey === 0) prefs.set("facet.dock", wanted ? "open" : "closed");
  setPane(paneKey, wanted ? { dockWanted: true, dockTab: "term", botPanel: false } : { dockWanted: false });
  if (wanted) requestAnimationFrame(() => focusShell(p.openId ?? `draft-${paneKey}`));
}

// ---------- Files
type Dir = { name: string; path: string; dirs: Map<string, Dir>; files: { name: string; path: string }[] };
function buildTree(paths: string[]) {
  const root: Dir = { name: "", path: "", dirs: new Map(), files: [] };
  for (const p of paths) {
    const parts = p.split("/");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      if (!node.dirs.has(part))
        node.dirs.set(part, { name: part, path: `${node.path}${part}/`, dirs: new Map(), files: [] });
      node = node.dirs.get(part) as Dir;
    }
    node.files.push({ name: parts.at(-1) ?? p, path: p });
  }
  return root;
}

const pad = (depth: number): CSSProperties => ({ paddingLeft: `${8 + depth * 14}px` });

function FileRow({ path, label, depth, paneKey }: { path: string; label: string; depth: number; paneKey: number }) {
  return (
    <button
      className="ws-row"
      type="button"
      style={pad(depth)}
      data-path={path}
      data-tip={t.dock.mentionTip({ path })}
      onClick={() => addMention(paneKey, path)}
    >
      <Icon id="i-file" />
      <span className="ws-name">{label}</span>
    </button>
  );
}

// Children are only built when a folder opens, so a big repo costs nothing until it is browsed.
function DirRows({
  node,
  depth,
  open,
  toggle,
  paneKey,
}: {
  node: Dir;
  depth: number;
  open: Set<string>;
  toggle: (p: string) => void;
  paneKey: number;
}) {
  return (
    <>
      {[...node.dirs.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => (
          <div key={d.path}>
            <button
              className="ws-row ws-dir"
              type="button"
              style={pad(depth)}
              aria-expanded={open.has(d.path)}
              onClick={() => toggle(d.path)}
            >
              <Icon id="i-chevron" className="chev" />
              <Icon id="i-folder" />
              <span className="ws-name">{d.name}</span>
            </button>
            <div>
              {open.has(d.path) && <DirRows node={d} depth={depth + 1} open={open} toggle={toggle} paneKey={paneKey} />}
            </div>
          </div>
        ))}
      {node.files
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f) => (
          <FileRow key={f.path} path={f.path} label={f.name} depth={depth} paneKey={paneKey} />
        ))}
    </>
  );
}

function Files({ dir, paneKey, stamp }: { dir: string | null; paneKey: number; stamp: number }) {
  const [list, setList] = useState<string[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new folder starts the panel over
  useEffect(() => {
    setQ("");
    setOpen(new Set());
  }, [dir]);
  useEffect(() => {
    let live = true;
    void stamp;
    workspaceFiles(dir).then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [dir, stamp]);
  const toggle = (p: string) => {
    const next = new Set(open);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    setOpen(next);
  };
  let body: ReactNode;
  if (!list) body = null;
  else if (!list.length) body = <div className="dock-empty">{t.dock.noFiles}</div>;
  else if (q.trim()) {
    const hits = rankFiles(q.trim(), list, 200);
    body = hits.length ? (
      hits.map((p) => <FileRow key={p} path={p} label={p} depth={0} paneKey={paneKey} />)
    ) : (
      <div className="dock-empty">{t.dock.nothing}</div>
    );
  } else body = <DirRows node={buildTree(list)} depth={0} open={open} toggle={toggle} paneKey={paneKey} />;
  return (
    <>
      <input
        className="dock-search"
        type="text"
        placeholder={m("Filter files…")}
        aria-label={m("Filter files")}
        autoComplete="off"
        spellCheck={false}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="dock-list">{body}</div>
    </>
  );
}

// ---------- Changes
type Change = { path: string; kind: string };
const KIND_NAME: Record<string, string> = {
  M: t.dock.modified,
  A: t.dock.added,
  D: t.dock.deleted,
  R: t.dock.renamed,
  U: t.dock.conflict,
  "?": t.dock.untracked,
};

function DiffBox({ dir, c, paneKey }: { dir: string | null; c: Change; paneKey: number }) {
  const [text, setText] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    let live = true;
    const colours = loadHighlight();
    invoke<string>("ws_diff", { dir, path: c.path, untracked: c.kind === "?" })
      .catch((e) => String(e))
      .then(async (v) => {
        await colours;
        if (live) setText(v);
      });
    return () => {
      live = false;
    };
  }, [dir, c.path, c.kind]);
  const lines = useMemo(() => (text ? diffLines(text) : []), [text]);
  // No height of its own: a line of "Loading…" moved the files below twice, when it came and when
  // the diff replaced it. The row breathes meanwhile (dock.css).
  if (text === null)
    return (
      <div className="ws-wait sr-only" role="status">
        {t.dock.loading}
      </div>
    );
  if (!text.trim())
    return (
      <pre className="ws-diff">
        <code className="hljs">{t.dock.noTextDiff}</code>
      </pre>
    );
  const send = () => {
    const l = at === null ? undefined : lines[at];
    if (!l || !note.trim()) return;
    const block = lineComment(c.path, l, note);
    setPane(paneKey, (p) => ({ draft: p.draft.trim() ? `${p.draft.trimEnd()}\n\n${block}` : block }));
    signal(paneKey, "focusDraft");
    signal(paneKey, "caretEnd");
    setAt(null);
    setNote("");
  };
  const closeNote = () => {
    const i = at;
    setAt(null);
    focusIfLost(() => box.current?.querySelector(`[data-i="${i}"]`));
  };
  return (
    <pre className="ws-diff" ref={box}>
      <code className="hljs">
        {lines.map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines never reorder
          <Fragment key={i}>
            {l.kind === "meta" ? (
              // biome-ignore lint/security/noDangerouslySetInnerHtml: hljs escapes the source
              <span className="dl" dangerouslySetInnerHTML={{ __html: highlightDiff(l.text) }} />
            ) : (
              <button
                type="button"
                className={cx("dl dl-btn", at === i && "on")}
                data-kind={l.kind}
                data-i={i}
                data-tip={l.line === null ? undefined : t.dock.commentTip({ n: l.line })}
                aria-label={t.dock.commentTip({ n: l.line ?? 0 })}
                onClick={() => setAt(at === i ? null : i)}
              >
                {/* biome-ignore lint/security/noDangerouslySetInnerHtml: hljs escapes the source */}
                <span dangerouslySetInnerHTML={{ __html: highlightDiff(l.text) || " " }} />
              </button>
            )}
            {at === i && (
              // biome-ignore lint/a11y/noStaticElementInteractions: Esc from the box or its buttons
              <span
                className="dl-note"
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.stopPropagation();
                  closeNote();
                }}
              >
                <textarea
                  // biome-ignore lint/a11y/noAutofocus: opened by the click on this line
                  autoFocus
                  rows={2}
                  value={note}
                  placeholder={t.dock.commentPlaceholder}
                  aria-label={t.dock.commentPlaceholder}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                <span className="dl-note-actions">
                  <button type="button" className="btn sm" onClick={closeNote}>
                    {t.common.cancel}
                  </button>
                  <button type="button" className="btn sm primary" disabled={!note.trim()} onClick={send}>
                    {t.dock.addToMessage}
                  </button>
                </span>
              </span>
            )}
          </Fragment>
        ))}
      </code>
    </pre>
  );
}

function CommitBar({ dir, onDone }: { dir: string | null; onDone: () => void }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const commit = () => {
    if (!dir || !msg.trim() || busy) return;
    setBusy(true);
    invoke<string>("ws_commit", { dir, message: msg })
      .then((hash) => {
        toast(t.dock.committed({ hash }));
        setMsg("");
        onDone();
      })
      .catch((e) => toast(String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <form
      className="commit-bar"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <input
        value={msg}
        placeholder={t.dock.commitPlaceholder}
        aria-label={t.dock.commitPlaceholder}
        onChange={(e) => setMsg(e.target.value)}
      />
      <button type="submit" className="btn sm primary" disabled={!msg.trim() || busy}>
        {t.dock.commit}
      </button>
    </form>
  );
}

function Changes({
  dir,
  list,
  error,
  paneKey,
  onCommitted,
}: {
  dir: string | null;
  list: Change[] | null;
  error: string | null;
  paneKey: number;
  onCommitted: () => void;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new folder closes the diffs
  useEffect(() => setOpen(new Set()), [dir]);
  if (error)
    return (
      <div className="dock-list">
        <div className="dock-empty">{error}</div>
      </div>
    );
  if (!list) return <div className="dock-list" />;
  if (!list.length)
    return (
      <div className="dock-list">
        <div className="dock-empty">{t.dock.noChanges}</div>
      </div>
    );
  return (
    <div className="dock-list">
      <CommitBar dir={dir} onDone={onCommitted} />
      {list.map((c) => {
        const slash = c.path.lastIndexOf("/");
        const on = open.has(c.path);
        return (
          <div className="ws-change" key={c.path}>
            <button
              className="ws-row"
              type="button"
              aria-expanded={on}
              onClick={() => {
                const next = new Set(open);
                if (on) next.delete(c.path);
                else next.add(c.path);
                setOpen(next);
              }}
            >
              <span className="ws-kind" data-k={c.kind} data-tip={KIND_NAME[c.kind] ?? ""}>
                {c.kind}
              </span>
              <span className="ws-name">{c.path.slice(slash + 1)}</span>
              {slash >= 0 && <span className="ws-dim">{c.path.slice(0, slash)}</span>}
            </button>
            <div>{on && <DiffBox dir={dir} c={c} paneKey={paneKey} />}</div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- Terminal
function Term({
  paneKey,
  conv,
  cwd,
  visible,
}: {
  paneKey: number;
  conv: string;
  cwd: string | null;
  visible: boolean;
}) {
  const hosts = useRef<HTMLDivElement>(null);
  const set = useStore(termSets, (s) => s[conv]) ?? tabSet(conv);
  const dead = useStore(deadShells, (s) => !!s[shellKey(conv, set.active)]);
  const focusNext = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the shell to show follows the tab
  useLayoutEffect(() => {
    const el = hosts.current;
    if (!el) return;
    if (!visible) return hideShells(el);
    showShell(conv, el, cwd, focusNext.current);
    focusNext.current = false;
  }, [conv, cwd, visible, set.active, set.ids.length]);
  useEffect(() => {
    const el = hosts.current;
    if (!el) return;
    const ro = new ResizeObserver(() => fitShell(conv));
    ro.observe(el);
    return () => ro.disconnect();
  }, [conv]);
  const pick = (n: number) => {
    focusNext.current = true;
    pickTab(conv, n);
  };
  return (
    // Keys typed in the terminal belong to the shell: the app's shortcuts (Esc stops a reply,
    // Ctrl+B hides the sidebar...) must not see them. Ctrl+` stays the way out.
    <div
      className={cx("dock-pane term-pane", dead && "ended")}
      role="tabpanel"
      hidden={!visible}
      onKeyDown={(e) => {
        if (e.ctrlKey && e.key === "`") return;
        e.stopPropagation();
        // The shell takes Tab for itself, so leaving it has its own keys (Ctrl+Tab, as in GTK).
        if (e.ctrlKey && e.key === "Tab") {
          e.preventDefault();
          paneHome(paneKey)?.focus();
        }
      }}
    >
      <div className="term-bar" role="tablist" aria-label={t.term.tabs}>
        {set.ids.map((n, i) => (
          // biome-ignore lint/a11y/useFocusableInteractive: the tab's own buttons take the focus
          <div key={n} className="term-tab" role="tab" aria-selected={n === set.active}>
            <button className="term-pick" type="button" onClick={() => pick(n)}>
              {t.term.tab({ n: i + 1 })}
            </button>
            <button
              className="term-x"
              type="button"
              aria-label={t.term.close({ n: i + 1 })}
              data-tip={t.term.closeTip}
              onClick={() => {
                focusNext.current = true;
                closeTab(conv, n);
              }}
            >
              <Icon id="w-close" />
            </button>
          </div>
        ))}
        <button
          className="term-add"
          type="button"
          aria-label={t.term.add}
          data-tip={t.term.add}
          onClick={() => {
            focusNext.current = true;
            addTab(conv);
          }}
        >
          <Icon id="i-plus" />
        </button>
      </div>
      <div className="term-hosts" ref={hosts} />
      <div className="term-ended">
        <span>{m("The terminal has ended.")}</span>
        <button
          className="btn sm"
          type="button"
          onClick={() => {
            focusNext.current = true;
            const el = hosts.current;
            if (el) showShell(conv, el, cwd, true);
          }}
        >
          {m("Open again")}
        </button>
      </div>
    </div>
  );
}

// ---------- The panel
const DOCK_MIN = 280;
const EDITOR_NAMES: Record<string, string> = { code: "VS Code", cursor: "Cursor", zed: "Zed" };
// Asked once per app run: installing an editor while Facet is open is rare enough.
let editorsAsked: Promise<string[]> | null = null;
function useFirstEditor() {
  const [first, setFirst] = useState<string | null>(null);
  useEffect(() => {
    editorsAsked ??= invoke<string[]>("editors").catch(() => []);
    editorsAsked.then((l) => setFirst(l[0] ?? null));
  }, []);
  return first;
}

export function Dock({ paneKey }: { paneKey: number }) {
  const wanted = usePane(paneKey, (p) => p.dockWanted);
  const tab = usePane(paneKey, (p) => p.dockTab);
  const dir = usePane(paneKey, (p) => (p.mode === "code" ? p.dir : null));
  const termConv = usePane(paneKey, (p) => p.openId ?? `draft-${paneKey}`);
  const aside = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => Number(prefs.get("facet.dockWidth")) || 0);
  const [stamp, setStamp] = useState(0);
  const editor = useFirstEditor();
  const [changes, setChanges] = useState<{ list: Change[] | null; error: string | null }>({ list: null, error: null });

  const available = (x: DockTab) => (x === "term" ? true : !!dir);
  const shown: DockTab = available(tab) ? tab : "term";

  // Ctrl+` from inside the terminal hides the panel with the focus in it.
  useLayoutEffect(() => {
    if (!wanted && aside.current?.contains(document.activeElement)) paneHome(paneKey)?.focus();
  }, [wanted, paneKey]);

  // Agent turns end and tools finish in bursts: one refresh after the burst.
  const timer = useRef(0);
  const refresh = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      forgetFiles(); // the agent may have created or removed files
      setStamp((n) => n + 1);
    }, 400);
  }, []);
  useSignal(paneKey, "dockRefresh", refresh);
  useEffect(() => {
    addEventListener("focus", refresh); // edits made outside the app
    return () => {
      removeEventListener("focus", refresh);
      clearTimeout(timer.current); // a closed pane's dock has nothing to refresh
    };
  }, [refresh]);

  // The badge counts even while the other tab is showing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when the tab changes
  useEffect(() => {
    if (!wanted || !dir) return setChanges({ list: null, error: null });
    let live = true;
    void stamp;
    invoke<Change[]>("ws_status", { dir })
      .then((list) => live && setChanges({ list, error: null }))
      .catch(
        (e) =>
          live && setChanges({ list: [], error: /not a git repository/i.test(String(e)) ? t.dock.notGit : String(e) }),
      );
    return () => {
      live = false;
    };
  }, [wanted, dir, stamp, tab]);

  const setTab = (x: DockTab) => {
    prefs.set("facet.dockTab", x);
    setPane(paneKey, { dockTab: x });
    if (x === "term") requestAnimationFrame(() => focusShell(termConv));
  };

  const clampW = (px: number) => {
    const app = aside.current?.closest(".pane-body") as HTMLElement | null;
    const max = Math.max(DOCK_MIN, (app?.clientWidth ?? 1200) - 360);
    return Math.round(Math.min(max, Math.max(DOCK_MIN, px)));
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const app = document.querySelector(".app");
    app?.classList.add("resizing");
    const right = aside.current?.getBoundingClientRect().right ?? 0;
    let x = e.clientX;
    const move = (ev: PointerEvent) => {
      x = ev.clientX;
      setWidth(clampW(right - x));
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      app?.classList.remove("resizing");
      const w = clampW(right - x);
      setWidth(w);
      prefs.set("facet.dockWidth", String(w));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  };

  const count = changes.list?.length ?? 0;
  const tabs: [DockTab, string][] = [
    ["files", m("Files")],
    ["changes", m("Changes")],
    ["term", m("Terminal")],
  ];
  return (
    <aside
      className="dock"
      ref={aside}
      hidden={!wanted}
      aria-label={m("Side panel")}
      style={width ? ({ "--dock-w": `${width}px` } as CSSProperties) : undefined}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable separator */}
      <div
        className="dock-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label={m("Resize panel")}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={down}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const step = (e.shiftKey ? 40 : 16) * (e.key === "ArrowLeft" ? 1 : -1);
          const w = clampW((aside.current?.offsetWidth ?? 400) + step);
          setWidth(w);
          prefs.set("facet.dockWidth", String(w));
        }}
      />
      <div className="dock-tabs" role="tablist" aria-label={m("Panel")}>
        {tabs.map(([x, label]) => (
          <button
            key={x}
            type="button"
            role="tab"
            aria-selected={shown === x}
            hidden={!available(x)}
            data-tip={x === "term" ? m("Terminal (Ctrl+`)") : undefined}
            onPointerEnter={x === "term" ? preloadTerm : undefined}
            onFocus={x === "term" ? preloadTerm : undefined}
            onClick={() => setTab(x)}
          >
            {label}
            {x === "changes" && (
              <i className="dock-count" hidden={!count}>
                {count}
              </i>
            )}
          </button>
        ))}
      </div>
      {/* Outside the tab list: it opens the editor, it is not a tab. */}
      {dir && editor && (
        <button
          type="button"
          className="icon-btn dock-editor"
          aria-label={t.dock.openIn({ name: EDITOR_NAMES[editor] ?? editor })}
          data-tip={t.dock.openIn({ name: EDITOR_NAMES[editor] ?? editor })}
          onClick={() => invoke("open_in_editor", { dir, editor }).catch((e) => toast(String(e)))}
        >
          <Icon id="i-external" />
        </button>
      )}
      {wanted && shown === "files" && (
        <div className="dock-pane" role="tabpanel">
          <Files dir={dir} paneKey={paneKey} stamp={stamp} />
        </div>
      )}
      {wanted && shown === "changes" && (
        <div className="dock-pane" role="tabpanel">
          {/* Outside the list: with everything committed there are no changes, but there is a push. */}
          {dir && <Ship key={dir} dir={dir} paneKey={paneKey} stamp={stamp} />}
          <Changes dir={dir} list={changes.list} error={changes.error} paneKey={paneKey} onCommitted={refresh} />
        </div>
      )}
      <Term paneKey={paneKey} conv={termConv} cwd={dir} visible={wanted && shown === "term"} />
    </aside>
  );
}
