// Código mode: the folder chip and its menu (recent folders, open another, worktree option and
// the worktree's setup script). src/code.rs does the work: folder picker, git, permissions.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "../../lib/api";
import { focusIfLost } from "../../lib/focus";
import { copyText, cx } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { prefs } from "../../lib/storage";
import { addNotice } from "../../state/actions";
import { usePane } from "../../state/hooks";
import { type Project, recents, setPane } from "../../state/panes";
import { useSignal } from "../../state/signals";
import { ensureTrust } from "../../state/trust";
import { toast } from "../../state/ui";
import { Icon } from "../Icon";
import { Pop } from "./Pop";

const MAX_PROJECTS = 8;
function remember(p: Project) {
  prefs.set(
    "facet.projects",
    JSON.stringify([p, ...recents().filter((r) => r.path !== p.path)].slice(0, MAX_PROJECTS)),
  );
}
function forget(path: string) {
  prefs.set("facet.projects", JSON.stringify(recents().filter((r) => r.path !== path)));
}

type Setup = { project: string; script: string; enabled: boolean; detected: boolean };

/** The branch of the folder the agent works in, read from git: it changes under the app's feet. */
function useBranch(paneKey: number) {
  const dir = usePane(paneKey, (p) => (p.mode === "code" ? p.dir : null));
  // The first message is when a new folder gets trusted, and only then can it be read.
  const chatting = usePane(paneKey, (p) => p.chatting);
  const [branch, setBranch] = useState<string | null>(null);
  const timer = useRef(0);
  const last = useRef(0); // only the newest read counts
  const read = useCallback(() => {
    const seq = ++last.current;
    const show = (b: string | null) => seq === last.current && setBranch(b);
    if (!dir) return show(null);
    invoke<string | null>("ws_branch", { dir }).then(show, () => show(null));
  }, [dir]);
  // Tools finish in bursts: one read after the burst.
  useSignal(paneKey, "dockRefresh", () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(read, 400);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again once the chat starts
  useEffect(() => {
    read();
    addEventListener("focus", read); // checkouts made outside the app
    return () => {
      last.current++;
      clearTimeout(timer.current);
      removeEventListener("focus", read);
    };
  }, [read, chatting]);
  return branch;
}

export function ProjectMenu({ paneKey }: { paneKey: number }) {
  const project = usePane(paneKey, (p) => p.project);
  const worktree = usePane(paneKey, (p) => p.worktree);
  const repeat = usePane(paneKey, (p) => !!p.repeat); // a bot works in the folder itself
  const locked = usePane(paneKey, (p) => p.locked);
  const chatting = usePane(paneKey, (p) => p.chatting);
  const [open, setOpen] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  useSignal(paneKey, "pickProject", () => setOpen(true));

  // The setup script of a new worktree (src/setup.rs), run right after it is created.
  useEffect(() => {
    const path = project?.path;
    if (!open || !path) return;
    invoke<Omit<Setup, "project">>("setup_get", { project: path })
      .then((s) => setSetup({ project: path, ...s }))
      .catch(() => setSetup(null));
  }, [open, project?.path]);

  const saveSetup = (s: Setup) => {
    setSetup(s);
    invoke("setup_set", { project: s.project, script: s.script, enabled: s.enabled }).catch((e) =>
      addNotice(paneKey, String(e)),
    );
  };

  // The question can open before the menu gives the focus back, and then has nowhere to return it.
  const trusted = async (path: string) => {
    const ok = await ensureTrust(path);
    focusIfLost(() => chip.current);
    return ok;
  };
  const use = async (path: string) => {
    setOpen(false);
    try {
      const info = await invoke<Project>("project_info", { path });
      if (!(await trusted(info.path))) return;
      remember(info);
      setPane(paneKey, (p) => ({ project: info, dir: info.path, worktree: info.git ? p.worktree : false }));
    } catch (e) {
      forget(path);
      addNotice(paneKey, String(e));
    }
  };
  const pick = async () => {
    setOpen(false);
    let info: Project | null;
    try {
      info = await invoke<Project | null>("project_pick");
    } catch (e) {
      return addNotice(paneKey, String(e));
    }
    if (!info) return;
    try {
      if (!(await trusted(info.path))) return;
    } catch (e) {
      return addNotice(paneKey, String(e));
    }
    remember(info);
    const picked = info;
    setPane(paneKey, (p) => ({ project: picked, dir: picked.path, worktree: picked.git ? p.worktree : false }));
  };

  const head = useBranch(paneKey);
  const branch = !locked && worktree && project?.git ? t.code.newWorktree : head;
  const tip = project && (branch ? `${project.path} · ${branch}` : project.path);
  const git = project?.git === true;
  // In the menu for any git folder, dimmed until it applies: shown only with the box ticked, it grew the
  // menu upwards and carried the box just clicked away from the pointer.
  const script = setup?.project === project?.path ? setup : null;
  const setupOn = worktree && !!script;
  return (
    <div className="composer-ctx" id="project-wrap">
      <Pop
        paneKey={paneKey}
        open={open}
        setOpen={(o) => setOpen(o && !chatting)}
        label={m("Project")}
        className="project-menu"
        align="start"
        // Opens on the folder in use.
        popup={{
          ref: menu,
          initialFocus: () => menu.current?.querySelector<HTMLElement>('.project-item[aria-pressed="true"]') ?? true,
        }}
        trigger={
          <button
            className={cx("model-chip", !project && "empty")}
            type="button"
            id="project-chip"
            ref={chip}
            aria-disabled={chatting}
            data-tip={tip ?? (chatting ? "" : t.code.pickFolderTip)}
          >
            <Icon id="i-folder" className="glyph" />
            <span id="project-name">{project ? project.name : t.code.pickFolder}</span>
            {branch && (
              <span className="branch">
                <Icon id="i-branch" />
                <span>{branch}</span>
              </span>
            )}
            <Icon id="i-chevron" className="chev" />
          </button>
        }
      >
        {recents().map((r) => (
          <button
            key={r.path}
            className="menu-item project-item"
            type="button"
            aria-pressed={r.path === project?.path}
            data-tip={r.path}
            onClick={() => use(r.path)}
          >
            <span className="pi-name">{r.name}</span>
            <span className="grow" />
            <Icon id="i-check" className="tick" />
          </button>
        ))}
        {recents().length > 0 && <div className="menu-sep" />}
        <button className="menu-item" type="button" onClick={pick}>
          <Icon id="i-folder" />
          {t.code.openFolder}
        </button>
        {/* The path was only in a tooltip, which cannot be selected. */}
        {project && (
          <button
            className="menu-item"
            type="button"
            data-tip={project.path}
            onClick={async () => {
              setOpen(false);
              toast((await copyText(project.path)) ? t.common.copied : t.common.copyFailed);
            }}
          >
            <Icon id="i-copy" />
            {t.code.copyPath}
          </button>
        )}
        {/* The menu stays open: it is a checkbox, not a choice. */}
        <button
          className="menu-item wt-row"
          type="button"
          aria-pressed={worktree && git}
          aria-disabled={!git || repeat}
          data-tip={repeat ? t.bots.noWorktree : git ? t.code.worktreeTip : t.code.gitOnly}
          onClick={() => git && !repeat && setPane(paneKey, (p) => ({ worktree: !p.worktree }))}
        >
          <span className="box" aria-hidden="true">
            <Icon id="i-check" />
          </span>
          {t.code.useWorktree}
        </button>
        {git && (
          <div className="wt-box" data-off={setupOn ? undefined : ""} inert={!setupOn}>
            <button
              className="menu-item wt-row"
              type="button"
              aria-pressed={script?.enabled ?? false}
              onClick={() => script && saveSetup({ ...script, enabled: !script.enabled })}
            >
              <span className="box" aria-hidden="true">
                <Icon id="i-check" />
              </span>
              {t.code.runSetup}
            </button>
            <div className="setup-edit">
              <textarea
                key={script ? script.project : ""} // uncontrolled: starts over once the script is read
                rows={3}
                spellCheck={false}
                defaultValue={script?.script}
                placeholder="npm ci"
                aria-label={t.code.setupScript}
                onChange={(e) => script && setSetup({ ...script, script: e.target.value })}
                onBlur={(e) => script && saveSetup({ ...script, script: e.target.value })}
              />
            </div>
          </div>
        )}
      </Pop>
    </div>
  );
}
