// What a pane shows, as tabs: the chat and its folder's files, changes and terminal. With the window
// to itself the pane has them over its sheet, chat included; in a split they head the side panel.
import { useEffect, useState } from "react";
import { invoke } from "../../lib/api";
import { m, t } from "../../lib/i18n";
import { prefs } from "../../lib/storage";
import { focusShell } from "../../lib/terminals";
import { useChanges } from "../../state/git";
import { useEntry, usePane, useUi } from "../../state/hooks";
import { type DockTab, setPane } from "../../state/panes";
import { toast, ui } from "../../state/ui";
import { Icon } from "../Icon";
import { preloadTerm } from "./Dock";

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

const TABS: [DockTab, string, string][] = [
  ["files", m("Files"), "i-file"],
  ["changes", m("Changes"), "i-diff"],
  ["term", m("Terminal"), "i-terminal"],
];

/** The tab that can be shown: without a folder there is only the terminal. */
export const shownTab = (tab: DockTab, dir: string | null): DockTab => (dir ? tab : "term");

export function ViewTabs({ paneKey, chat }: { paneKey: number; chat?: boolean }) {
  const open = usePane(paneKey, (p) => p.dockWanted);
  const tab = usePane(paneKey, (p) => p.dockTab);
  const dir = usePane(paneKey, (p) => (p.mode === "code" ? p.dir : null));
  const termConv = usePane(paneKey, (p) => p.openId ?? `draft-${paneKey}`);
  const conv = usePane(paneKey, (p) => p.conv);
  const wide = useUi((s) => s.dockWide) && !!chat;
  const count = useChanges(dir).list?.length ?? 0;
  const editor = useFirstEditor();
  // Covered by another tab, the chat still says that it needs the user.
  const asks = useEntry(conv, (e) => e?.items.some((it) => it.k === "perm" && !it.settled) ?? false);
  const shown = open ? shownTab(tab, dir) : null;

  const show = (x: DockTab | null) => {
    if (x) prefs.set("facet.dockTab", x);
    // What the next launch opens; a split pane's own panel is not remembered.
    if (paneKey === 0) prefs.set("facet.dock", x ? "open" : "closed");
    setPane(paneKey, x ? { dockWanted: true, dockTab: x, botPanel: false } : { dockWanted: false });
    if (x === "term") requestAnimationFrame(() => focusShell(termConv));
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a named row of buttons
    <div className="view-tabs" role="group" aria-label={m("Views")}>
      {chat && (
        <button
          type="button"
          aria-pressed={!shown || !wide}
          data-state={shown && wide && asks ? "needs" : undefined}
          onClick={() => show(null)}
        >
          <Icon id="i-chat" />
          Chat
          <i className="conv-dot" aria-hidden="true" />
        </button>
      )}
      {TABS.filter(([x]) => dir || x === "term").map(([x, label, icon]) => (
        <button
          key={x}
          type="button"
          aria-pressed={shown === x}
          data-tip={x === "term" ? m("Terminal (Ctrl+`)") : undefined}
          onPointerEnter={x === "term" ? preloadTerm : undefined}
          onFocus={x === "term" ? preloadTerm : undefined}
          // Beside the chat, the tab that is open closes the panel.
          onClick={() => show(chat && !wide && shown === x ? null : x)}
        >
          <Icon id={icon} />
          {label}
          {x === "changes" && count > 0 && <span className="view-count">{count}</span>}
        </button>
      ))}
      <span className="grow" />
      {chat && shown && (
        <button
          type="button"
          className="icon-btn"
          aria-label={m("Beside the chat")}
          data-tip={m("Beside the chat")}
          aria-pressed={!wide}
          onClick={() => {
            prefs.set("facet.dockWide", wide ? "0" : "1");
            ui.setState({ dockWide: !wide });
          }}
        >
          <Icon id="i-panel" />
        </button>
      )}
      {dir && editor && (
        <button
          type="button"
          className="icon-btn"
          aria-label={t.dock.openIn({ name: EDITOR_NAMES[editor] ?? editor })}
          data-tip={t.dock.openIn({ name: EDITOR_NAMES[editor] ?? editor })}
          onClick={() => invoke("open_in_editor", { dir, editor }).catch((e) => toast(String(e)))}
        >
          <Icon id="i-external" />
        </button>
      )}
    </div>
  );
}
