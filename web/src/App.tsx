// The window: title bar, sidebar, the split panes and what floats over them.
import { CSPProvider } from "@base-ui/react/csp-provider";
import { type CSSProperties, useEffect, useState } from "react";
import { toggleTerminal } from "./components/dock/Dock";
import { usePaneLook } from "./components/Pane";
import { Sidebar } from "./components/Sidebar";
import { autoSplit, closePane, restoreLayout, Split, splitPane } from "./components/Split";
import { TitleBar } from "./components/TitleBar";
import { Toast } from "./components/Toast";
import { Tooltip } from "./components/Tooltip";
import { TrustDialog } from "./components/TrustDialog";
import { UpdateBanner } from "./components/Updater";
import { AGENTS } from "./lib/agents";
import { appWindow, webview } from "./lib/api";
import { copyText } from "./lib/format";
import { t } from "./lib/i18n";
import { startLinks } from "./lib/links";
import { prefs } from "./lib/storage";
import { dropTerms, startTerminals } from "./lib/terminals";
import { syncTray } from "./lib/tray";
import { newChat, setAgent } from "./state/actions";
import { startAgents } from "./state/agents";
import { startCatalog } from "./state/catalog";
import { getEntry, startChatEvents } from "./state/chats";
import { useUi } from "./state/hooks";
import { getPane, layout } from "./state/panes";
import { onSignal } from "./state/signals";
import { openSearch, setCollapsed, startConvs, toast, ui } from "./state/ui";

// Ctrl + / Ctrl - / Ctrl 0, like a browser, remembered across launches. The whole webview zooms.
const ZOOMS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
function setZoom(z: number) {
  prefs.set("facet.zoom", String(z));
  webview.setZoom(z).catch(() => {});
}

function copyLastReply() {
  const p = getPane(layout.getState().focused);
  const last = p && getEntry(p.conv)?.items.findLast((it) => it.k === "assistant" && it.text);
  if (last && last.k === "assistant")
    copyText(last.text).then((ok) => toast(ok ? t.common.copied : t.common.copyFailed));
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
    return splitPane(focused, e.shiftKey ? "col" : "row", "after");
  }
  if (e.shiftKey) {
    if (k === "c") {
      e.preventDefault();
      copyLastReply();
    }
    return;
  }
  if (k === "t") {
    e.preventDefault();
    autoSplit();
  } else if (k === "w" && focused !== 0) {
    e.preventDefault();
    closePane(focused);
  } else if (k === "n") {
    e.preventDefault();
    newChat(focused);
  } else if (k === "b") {
    e.preventDefault();
    setCollapsed(!ui.getState().collapsed);
  } else if (k === ",") {
    e.preventDefault();
    ui.setState({ settings: true });
  } else if (k === "k") {
    e.preventDefault();
    openSearch();
  } else if (k === "f") {
    // The webview has no find of its own; this one searches the focused pane's conversation.
    e.preventDefault();
    if (focused === 0 && ui.getState().settings) return;
    if (ui.getState().findPane === focused) dispatchEvent(new Event("facet-find"));
    else ui.setState({ findPane: focused });
  } else if (k >= "1" && k <= String(AGENTS.length)) {
    e.preventDefault();
    setAgent(focused, AGENTS[Number(k) - 1]);
  }
}

export function App() {
  const collapsed = useUi((s) => s.collapsed);
  const [sbWidth, setSbWidth] = useState<number | null>(() => Number(prefs.get("facet.sidebarWidth")) || null);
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
    // The entrance (greeting, cards, composer) has played by now: from here on it never replays,
    // so resizing or switching modes can't make things blink.
    const entered = setTimeout(() => {
      document.documentElement.dataset.entered = "";
    }, 1000);
    document.fonts.ready.then(() => {
      restoreLayout();
      requestAnimationFrame(() => document.body.classList.add("ready"));
    });
    return () => {
      for (const off of offs) off();
      document.removeEventListener("keydown", onShortcut);
      removeEventListener("dragover", stop);
      removeEventListener("drop", stop);
      removeEventListener("resize", resize);
      clearTimeout(entered);
    };
  }, []);

  return (
    <CSPProvider disableStyleElements>
      <TitleBar />
      {/* A strip across the window under the title bar: it pushes the app down instead of covering it. */}
      <UpdateBanner />
      <TrustDialog />
      <div
        className={`app${collapsed ? " collapsed" : ""}`}
        id="app"
        style={sbWidth ? ({ "--sb-w": `${sbWidth}px` } as CSSProperties) : undefined}
      >
        <Sidebar width={sbWidth} setWidth={setSbWidth} />
        <Split />
      </div>
      <Toast />
      <Tooltip />
    </CSPProvider>
  );
}
