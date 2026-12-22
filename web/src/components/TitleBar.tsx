// The window's title bar (the native frame is off; see tauri.conf.json) and the header of every
// other pane. Both carry the pane's own tools: side panel, new pane, the "…" menu.
import { Menu } from "@base-ui/react/menu";
import { useEffect, useState } from "react";
import { AGENT_NAMES, AGENTS } from "../lib/agents";
import { appWindow } from "../lib/api";
import { tokenFmt } from "../lib/format";
import { m, t } from "../lib/i18n";
import { exportConv, handoff, toggleRemote } from "../state/actions";
import { useEntry, usePane, useUi } from "../state/hooks";
import { paneAgent } from "../state/panes";
import { useTeamState } from "../state/team";
import { closeSearch, openSearch, setCollapsed, ui } from "../state/ui";
import { preloadTerm, toggleDock } from "./dock/Dock";
import { Icon } from "./Icon";
import { autoSplit, closePane } from "./Split";
import { usageTip, usageTotal } from "./thread/Thread";

function MoreMenu({ paneKey }: { paneKey: number }) {
  const openId = usePane(paneKey, (p) => p.openId);
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const remote = useEntry(conv, (e) => e?.remoteUrl ?? null);
  // Its place is kept until the chat has an id (the first reply): coming in late, it pushed the
  // buttons beside it.
  if (!openId) return <span className="icon-btn" aria-hidden="true" />;
  return (
    <Menu.Root>
      <Menu.Trigger className="icon-btn" aria-label={m("More chat actions")} data-tip={m("More actions")}>
        <Icon id="i-more" />
      </Menu.Trigger>
      <Menu.Portal keepMounted>
        <Menu.Positioner className="bu-pos" side="bottom" align="end" sideOffset={6}>
          <Menu.Popup className="menu glass conv-menu" id="tb-menu" aria-label={m("Chat actions")}>
            <Menu.Item className="menu-item" onClick={() => exportConv(openId)}>
              <Icon id="i-download" />
              {m("Export Markdown")}
            </Menu.Item>
            {/* Only Claude has it, and only for a chat that already exists. */}
            {agent === "claude" && (
              <Menu.Item className="menu-item" onClick={() => toggleRemote(paneKey)}>
                <Icon id="i-globe" />
                <span>{remote ? t.app.remoteOff : t.app.remoteOn}</span>
              </Menu.Item>
            )}
            <Menu.Separator className="menu-sep" />
            {/* Handing off to the agent the chat already uses would only copy it. */}
            {AGENTS.filter((a) => a !== agent).map((a) => (
              <Menu.Item key={a} className="menu-item" onClick={() => handoff(paneKey, openId, a)}>
                <Icon id={`g-${a}`} className="glyph" />
                {t.app.continueWith({ agent: AGENT_NAMES[a] })}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Title, folder, tokens and the pane's own tools. */
function PaneTools({ paneKey, drag }: { paneKey: number; drag: boolean }) {
  const title = usePane(paneKey, (p) => p.title);
  const settings = useUi((s) => s.settings) && paneKey === 0;
  const making = usePane(paneKey, (p) => !!p.making);
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const totals = useEntry(conv, (e) => e?.totals ?? null);
  const project = usePane(paneKey, (p) => (p.mode === "code" ? p.project : null));
  const dockOpen = usePane(paneKey, (p) => p.dockWanted);
  const region = drag ? { "data-tauri-drag-region": "" } : {};
  return (
    <>
      {/* The settings view owns the title bar while it is open. */}
      <span className="tb-title" {...region}>
        {settings ? t.common.settings : (title ?? (making ? t.bots.add : t.common.newChat))}
      </span>
      {project && (
        <span className="tb-project" id="tb-project" data-tip={project.path}>
          {project.name}
        </span>
      )}
      {totals && (
        <span className="tb-usage" {...region} title={usageTip(totals)}>
          {t.app.chatTokens({ n: tokenFmt.format(usageTotal(totals, agent)) })}
        </span>
      )}
      <button
        className="icon-btn"
        type="button"
        id="dock-toggle"
        aria-label={dockOpen ? t.dock.close : t.dock.open}
        aria-expanded={dockOpen}
        data-tip={m("Terminal, files and changes")}
        onPointerEnter={preloadTerm}
        onFocus={preloadTerm}
        onClick={() => toggleDock(paneKey)}
      >
        <Icon id="i-terminal" />
      </button>
      <button
        className="icon-btn"
        type="button"
        id="split-btn"
        aria-label={m("New pane")}
        data-tip={m("New pane (Ctrl+T)")}
        onClick={() => autoSplit()}
      >
        <Icon id="i-split" />
      </button>
      <MoreMenu paneKey={paneKey} />
    </>
  );
}

export function TitleBar() {
  const collapsed = useUi((s) => s.collapsed);
  const searchOpen = useUi((s) => s.searchOpen);
  const onTeam = useTeamState((s) => s.open !== null);
  const [maxed, setMaxed] = useState(false);
  useEffect(() => {
    const sync = () => appWindow.isMaximized().then(setMaxed);
    sync();
    const off = appWindow.onResized(sync);
    return () => {
      off.then((f) => f());
    };
  }, []);
  const label = collapsed ? t.app.openSidebar : t.app.collapseSidebar;
  return (
    <header className="titlebar" data-tauri-drag-region="">
      <div className="tb-tools">
        <button
          className="icon-btn"
          type="button"
          id="sidebar-toggle"
          aria-label={label}
          data-tip={label}
          onClick={() => setCollapsed(!collapsed)}
        >
          <Icon id="i-sidebar" />
        </button>
        <button
          className="icon-btn"
          type="button"
          aria-label={m("Search chats")}
          aria-expanded={searchOpen}
          aria-controls="sb-search"
          data-tip={m("Search chats (Ctrl+K)")}
          onClick={() => (searchOpen ? closeSearch() : openSearch())}
        >
          <Icon id="i-search" />
        </button>
      </div>
      {/* A team covers the first pane: tools for it would act on what cannot be seen. */}
      {onTeam ? <span className="tb-title" data-tauri-drag-region="" /> : <PaneTools paneKey={0} drag />}
      <div className="win-ctl">
        <button className="win-btn" type="button" aria-label={m("Minimize")} onClick={() => appWindow.minimize()}>
          <Icon id="w-min" />
        </button>
        <button
          className={`win-btn${maxed ? " maximized" : ""}`}
          type="button"
          aria-label={maxed ? t.app.restore : t.app.maximize}
          onClick={() => appWindow.toggleMaximize()}
        >
          <Icon id="w-max" className="ic-max" />
          <Icon id="w-restore" className="ic-restore" />
        </button>
        <button className="win-btn win-close" type="button" aria-label={m("Close")} onClick={() => appWindow.close()}>
          <Icon id="w-close" />
        </button>
      </div>
    </header>
  );
}

/** The header of a pane past the first: the title bar without the window's tools. It must not
 * drag the window. */
export function PaneBar({ paneKey }: { paneKey: number }) {
  return (
    <header className="titlebar pane-bar">
      <PaneTools paneKey={paneKey} drag={false} />
      <button
        className="icon-btn pane-close"
        type="button"
        aria-label={m("Close pane")}
        data-tip={m("Close pane (Ctrl+W)")}
        onClick={() => closePane(paneKey)}
      >
        <Icon id="w-close" />
      </button>
    </header>
  );
}

export const openSettings = () => ui.setState({ settings: true });
