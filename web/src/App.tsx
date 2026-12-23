// The window: title bar, sidebar, the split panes and what floats over them.
import { CSPProvider } from "@base-ui/react/csp-provider";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CommandPalette } from "./components/CommandPalette";
import { toggleTerminal } from "./components/dock/Dock";
import { Icon } from "./components/Icon";
import { loadSettings, usePaneLook } from "./components/Pane";
import { Rail } from "./components/Rail";
import { Sidebar } from "./components/Sidebar";
import { autoSplit, closePane, restoreLayout, Split, splitPane } from "./components/Split";
import { TitleBar } from "./components/TitleBar";
import { Toast } from "./components/Toast";
import { Tooltip } from "./components/Tooltip";
import { TrustDialog } from "./components/TrustDialog";
import { TeamView } from "./components/team/TeamView";
import { UpdateBanner } from "./components/Updater";
import { AGENT_NAMES, AGENTS } from "./lib/agents";
import { appWindow, webview } from "./lib/api";
import type { Command } from "./lib/commands";
import { focusIfLost } from "./lib/focus";
import { copyText, cx } from "./lib/format";
import { t } from "./lib/i18n";
import { startLinks } from "./lib/links";
import { loadHighlight } from "./lib/markdown";
import { arriveArea } from "./lib/morph";
import { prefs } from "./lib/storage";
import { dropTerms, startTerminals } from "./lib/terminals";
import { syncTray } from "./lib/tray";
import { exportConv, setAgent } from "./state/actions";
import { startAgents } from "./state/agents";
import { startBots } from "./state/bots";
import { startCatalog } from "./state/catalog";
import { getEntry, startChatEvents } from "./state/chats";
import { useLayout, useUi } from "./state/hooks";
import { getPane, layout, uncover } from "./state/panes";
import { startChat } from "./state/project";
import { onSignal, signal } from "./state/signals";
import { AREA, closeTeam, onScreen, startTeams, useTeamState } from "./state/team";
import { setCollapsed, startConvs, toast, togglePalette, ui } from "./state/ui";

// Ctrl + / Ctrl - / Ctrl 0, like a browser, remembered across launches. The whole webview zooms.
const ZOOMS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
function setZoom(z: number) {
  prefs.set("facet.zoom", String(z));
  webview.setZoom(z).catch(() => {});
}

function copyLastReply() {
  const p = getPane(onScreen());
  const last = p && getEntry(p.conv)?.items.findLast((it) => it.k === "assistant" && it.text);
  if (last && last.k === "assistant")
    copyText(last.text).then((ok) => toast(ok ? t.common.copied : t.common.copyFailed));
}

function zoomStep(dir: 1 | -1 | 0) {
  const zoom = Number(prefs.get("facet.zoom")) || 1;
  const zi = ZOOMS.indexOf(ZOOMS.includes(zoom) ? zoom : 1);
  setZoom(dir === 0 ? 1 : ZOOMS[Math.min(Math.max(zi + dir, 0), ZOOMS.length - 1)]);
}

// The same actions as the shortcuts below, for the palette; built each time it opens, so only
// what applies to the focused pane is listed.
function paletteCommands(): Command[] {
  const icon = (id: string) => <Icon id={id} />;
  const p = t.palette;
  const focused = layout.getState().focused;
  const seen = onScreen();
  const pane = getPane(seen);
  // These change the split, which the team view hides.
  const onSplit = (f: () => unknown) => () => {
    closeTeam();
    f();
  };
  const list: Command[] = [
    {
      id: "new-chat",
      icon: icon("i-compose"),
      label: p.newChat,
      keys: "Ctrl+N",
      run: onSplit(() => startChat(focused)),
    },
    { id: "new-pane", icon: icon("i-split"), label: p.newPane, keys: "Ctrl+T", run: onSplit(() => autoSplit()) },
    {
      id: "split-right",
      icon: icon("i-split"),
      label: p.splitRight,
      keys: "Ctrl+\\",
      run: onSplit(() => splitPane(focused, "row", "after")),
    },
    {
      id: "split-down",
      icon: icon("i-split"),
      label: p.splitDown,
      keys: "Ctrl+Shift+\\",
      run: onSplit(() => splitPane(focused, "col", "after")),
    },
  ];
  if (focused !== 0 && seen === focused)
    list.push({
      id: "close-pane",
      icon: icon("w-close"),
      label: p.closePane,
      keys: "Ctrl+W",
      run: () => closePane(focused),
    });
  if (pane?.chatting)
    list.push({
      id: "find",
      icon: icon("i-search"),
      label: p.find,
      keys: "Ctrl+F",
      run: () => {
        uncover(seen);
        ui.setState({ findPane: seen });
      },
    });
  list.push(
    {
      id: "sidebar",
      icon: icon("i-sidebar"),
      label: p.sidebar,
      keys: "Ctrl+B",
      run: () => setCollapsed(!ui.getState().collapsed),
    },
    {
      id: "settings",
      icon: icon("i-settings"),
      label: p.settings,
      keys: "Ctrl+,",
      run: () => ui.setState({ settings: true }),
    },
    {
      id: "terminal",
      icon: icon("i-terminal"),
      label: p.terminal,
      keys: "Ctrl+`",
      run: onSplit(() => toggleTerminal(focused)),
    },
  );
  if (pane?.chatting)
    list.push({ id: "copy", icon: icon("i-copy"), label: p.copyReply, keys: "Ctrl+Shift+C", run: copyLastReply });
  const open = pane?.openId;
  if (open) list.push({ id: "export", icon: icon("i-download"), label: p.exportChat, run: () => exportConv(open) });
  for (const [i, a] of AGENTS.entries())
    list.push({
      id: `agent-${a}`,
      icon: <Icon id={`g-${a}`} className="glyph" />,
      label: p.switchAgent({ name: AGENT_NAMES[a] }),
      keys: `Ctrl+${i + 1}`,
      run: onSplit(() => setAgent(focused, a)),
    });
  list.push(
    { id: "zoom-in", icon: icon("i-plus"), label: p.zoomIn, keys: "Ctrl+=", run: () => zoomStep(1) },
    { id: "zoom-out", icon: icon("w-min"), label: p.zoomOut, keys: "Ctrl+-", run: () => zoomStep(-1) },
    { id: "zoom-reset", icon: icon("i-undo"), label: p.zoomReset, keys: "Ctrl+0", run: () => zoomStep(0) },
    {
      id: "fullscreen",
      icon: icon("i-external"),
      label: p.fullscreen,
      keys: "F11",
      run: () => appWindow.isFullscreen().then((f) => appWindow.setFullscreen(!f)),
    },
  );
  return list;
}

// ABNT2 keyboards have the backslash key next to Z, which reports IntlBackslash.
const isSplitKey = (e: KeyboardEvent) => e.code === "Backslash" || e.code === "IntlBackslash";

function onShortcut(e: KeyboardEvent) {
  if (e.key === "F11" && !e.repeat) {
    // Like a browser: the native frame is off, so nothing else offers it.
    e.preventDefault();
    appWindow.isFullscreen().then((f) => appWindow.setFullscreen(!f));
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  const focused = layout.getState().focused;
  if (e.ctrlKey && !e.shiftKey && !e.metaKey && e.key === "`") {
    e.preventDefault();
    closeTeam(); // like every shortcut below that changes the split: the team view hides it
    return toggleTerminal(focused);
  }
  const zoom = Number(prefs.get("facet.zoom")) || 1;
  const zi = ZOOMS.indexOf(ZOOMS.includes(zoom) ? zoom : 1);
  const zoomTo =
    e.key === "=" || e.key === "+"
      ? ZOOMS[Math.min(zi + 1, ZOOMS.length - 1)]
      : e.key === "-" || e.key === "_"
        ? ZOOMS[Math.max(zi - 1, 0)]
        : e.key === "0"
          ? 1
          : null;
  if (zoomTo !== null) {
    // No animation: it is a keyboard action.
    e.preventDefault();
    return setZoom(zoomTo);
  }
  if (isSplitKey(e)) {
    e.preventDefault();
    closeTeam();
    return splitPane(focused, e.shiftKey ? "col" : "row", "after");
  }
  if (e.shiftKey) {
    if (k === "c") {
      e.preventDefault();
      copyLastReply();
    } else if (k === "p") {
      e.preventDefault();
      togglePalette("commands");
    } else if (k === "m" || k === "e") {
      e.preventDefault();
      const seen = onScreen();
      if (seen === 0 && ui.getState().settings) return;
      uncover(seen);
      signal(seen, k === "m" ? "openModes" : "openEffort");
    }
    return;
  }
  if (k === "t") {
    e.preventDefault();
    closeTeam();
    autoSplit();
  } else if (k === "w" && onScreen() !== focused) {
    e.preventDefault();
    closeTeam(); // it closes what is on screen, not a pane behind it
  } else if (k === "w" && focused !== 0) {
    e.preventDefault();
    closePane(focused);
  } else if (k === "n") {
    e.preventDefault();
    closeTeam();
    startChat(focused);
  } else if (k === "b") {
    e.preventDefault();
    setCollapsed(!ui.getState().collapsed);
  } else if (k === ",") {
    e.preventDefault();
    ui.setState({ settings: true });
  } else if (k === "k") {
    e.preventDefault();
    togglePalette("all");
  } else if (k === "f") {
    // The webview has no find of its own; this one searches the focused pane's conversation.
    e.preventDefault();
    const seen = onScreen();
    if (seen === 0 && ui.getState().settings) return;
    uncover(seen);
    if (ui.getState().findPane === seen) dispatchEvent(new Event("facet-find"));
    else ui.setState({ findPane: seen });
  } else if (k >= "1" && k <= String(AGENTS.length)) {
    e.preventDefault();
    closeTeam();
    setAgent(focused, AGENTS[Number(k) - 1]);
  }
}

export function App() {
  const collapsed = useUi((s) => s.collapsed);
  const openedTeam = useTeamState((s) => s.open);
  const teamOpen = openedTeam !== null;
  const split = useLayout((s) => !("leaf" in s.tree));
  // The chat breaks into pieces that build the board, and back.
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the area on screen changes
  useLayoutEffect(() => {
    if (!first.current) arriveArea(AREA);
    first.current = false;
  }, [teamOpen]);
  const [sbWidth, setSbWidth] = useState<number | null>(() => Number(prefs.get("facet.sidebarWidth")) || null);
  // On the root: the title bar, over the sidebar, follows it too.
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    if (sbWidth) style.setProperty("--sb-w", `${sbWidth}px`);
    else style.removeProperty("--sb-w");
  }, [sbWidth]);
  // The window's own theme (title bar, sidebar) is the first pane's.
  const look = usePaneLook(0);
  useEffect(() => {
    document.documentElement.dataset.agent = look;
  }, [look]);

  useEffect(() => {
    const offs = [
      startChatEvents(),
      startCatalog(),
      startConvs(),
      startAgents(),
      startTerminals(),
      startBots(),
      startTeams(),
      startLinks(),
      onSignal(-1, "termDrop", (key) => dropTerms(String(key))),
    ];
    // Rust starts with closing = quitting; the saved choice and the menu labels come from here.
    syncTray().catch(() => {});
    const saved = Number(prefs.get("facet.zoom"));
    if (ZOOMS.includes(saved) && saved !== 1) setZoom(saved);
    document.addEventListener("keydown", onShortcut);
    // A file dropped anywhere but the chat would otherwise make the webview navigate to it.
    const stop = (e: DragEvent) => e.preventDefault();
    addEventListener("dragover", stop);
    addEventListener("drop", stop);
    // Crossing into a narrow window folds the sidebar away; widening again leaves it to the user.
    let wasNarrow = innerWidth < 720;
    const resize = () => {
      const narrow = innerWidth < 720;
      if (narrow && !wasNarrow) setCollapsed(true, true);
      wasNarrow = narrow;
    };
    addEventListener("resize", resize);
    document.fonts.ready.then(() => {
      restoreLayout();
      focusIfLost(); // ready to type at launch
      requestAnimationFrame(() => document.body.classList.add("ready"));
    });
    // Once the window has settled: shortcuts (Ctrl+,) and the first reply have no hover to warn them.
    const later = setTimeout(() => {
      loadHighlight();
      loadSettings().catch(() => {}); // opening it tries again
    }, 2000);
    return () => {
      clearTimeout(later);
      for (const off of offs) off();
      document.removeEventListener("keydown", onShortcut);
      removeEventListener("dragover", stop);
      removeEventListener("drop", stop);
      removeEventListener("resize", resize);
    };
  }, []);

  return (
    <CSPProvider disableStyleElements>
      <TitleBar />
      <UpdateBanner />
      <TrustDialog />
      <div className={cx("app", collapsed && "collapsed", split && !teamOpen && "split-on")} id="app">
        <Rail />
        <Sidebar width={sbWidth} setWidth={setSbWidth} />
        {teamOpen ? <TeamView key={openedTeam} /> : <Split />}
      </div>
      <CommandPalette commands={paletteCommands} />
      <Toast />
      <Tooltip />
    </CSPProvider>
  );
}
