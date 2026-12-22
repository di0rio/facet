// One pane: its chat (thread, home, composer), its own side panel and, past the first pane, its
// own header. Pane 0 also holds the settings view: one per window.
import { type ComponentType, type CSSProperties, useEffect, useRef, useState } from "react";
import { cx } from "../lib/format";
import { t } from "../lib/i18n";
import { prefs } from "../lib/storage";
import { focusPane, stopReply } from "../state/actions";
import { addFiles } from "../state/attach";
import { getEntry } from "../state/chats";
import { useCatalog, useLayout, usePane, useUi } from "../state/hooks";
import { getPane, hasKeys, layout, setPane } from "../state/panes";
import { ui } from "../state/ui";
import { BotBar } from "./bots/BotBar";
import { BotHero } from "./bots/BotHero";
import { BotPanel } from "./bots/BotPanel";
import { Composer } from "./composer/Composer";
import { Dock } from "./dock/Dock";
import { Queue } from "./home/Queue";
import { Resume } from "./home/Resume";
import { SetupCard } from "./home/Setup";
import { Sky } from "./home/Sky";
import { Tasks } from "./home/Tasks";
import { PaneBar } from "./TitleBar";
import { FindBar } from "./thread/FindBar";
import { AgentsPill, Thread } from "./thread/Thread";

// Settings come in a chunk of their own. Not React's lazy: Suspense holds back what it reveals for up
// to 300 ms, also when the chunk was already here.
let Settings: ComponentType | null = null;
export const loadSettings = () =>
  import("./settings/Settings").then((m) => {
    Settings = m.Settings;
  });
function SettingsView() {
  const [, loaded] = useState(false);
  useEffect(() => {
    if (Settings) return;
    loadSettings().then(
      () => loaded(true),
      (e) => {
        console.error(e);
        ui.setState({ settings: false }); // back to the chat, not an empty page; opening it tries again
      },
    );
  }, []);
  return Settings && <Settings />;
}

// An image dragged from inside the app (a tool result, a chip) carries only its data: URL, not a
// file, and dragover can't read the URL yet: remember it from dragstart.
let dragged = "";
addEventListener("dragstart", (e) => {
  // From the conversation only: a composer chip dragged back onto the chat would attach twice.
  const img = e.target instanceof HTMLImageElement && e.target.closest(".thread") ? e.target : null;
  const src = img?.src ?? "";
  dragged = /^data:image\/[\w.+-]+;base64,/.test(src) ? src : "";
});
addEventListener("dragend", () => {
  dragged = "";
});
// Decoded by hand: the CSP's connect-src has no data:, so fetch(src) would be refused.
function draggedFile(): File | null {
  const [head, b64] = dragged.split(",");
  const mime = head.slice(5, head.indexOf(";"));
  try {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new File([bytes], `image.${mime.split("/")[1].replace("jpeg", "jpg")}`, { type: mime });
  } catch {
    return null;
  }
}

/** The look of a pane: its agent's colors, or the pet pinned in Settings. */
export function usePaneLook(paneKey: number) {
  const agent = usePane(paneKey, (p) => p.convAgent ?? p.agent);
  useCatalog((s) => s.picks); // the pin is a pick too
  const pet = prefs.get("facet.pet");
  return pet && ["claude", "codex", "gemini", "grok", "cursor", "opencode"].includes(pet) ? pet : agent;
}

function Main({ paneKey }: { paneKey: number }) {
  const chatting = usePane(paneKey, (p) => p.chatting);
  const settings = useUi((s) => s.settings) && paneKey === 0;
  const making = usePane(paneKey, (p) => !!p.making);
  const look = usePaneLook(paneKey);
  const main = useRef<HTMLElement>(null);
  const [drop, setDrop] = useState(false);

  // Native file drops are off (dragDropEnabled), so the page gets them. Files dropped anywhere on
  // the chat are attached, not only on the composer: the thread is the big target people aim at.
  const hasFiles = (e: React.DragEvent) => !!dragged || [...(e.dataTransfer?.types ?? [])].includes("Files");
  return (
    <main
      ref={main}
      className={cx("main", chatting && "chatting", settings && "settings")}
      onPointerDownCapture={() => layout.getState().focused !== paneKey && focusPane(paneKey, false)}
      onFocusCapture={() => layout.getState().focused !== paneKey && focusPane(paneKey, false)}
      onDragOver={(e) => {
        if (!hasFiles(e) || settings) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDrop(true);
      }}
      onDragLeave={(e) => {
        if (!main.current?.contains(e.relatedTarget as Node)) setDrop(false);
      }}
      onDrop={(e) => {
        setDrop(false);
        if (!hasFiles(e) || settings) return;
        e.preventDefault();
        // Some sources (a browser tab, some file managers) list the file only among the items.
        const d = e.dataTransfer;
        const own = dragged && !d.files.length ? draggedFile() : null;
        dragged = "";
        const files = own
          ? [own]
          : d.files.length
            ? [...d.files]
            : [...d.items]
                .filter((i) => i.kind === "file")
                .map((i) => i.getAsFile())
                .filter((f): f is File => f !== null);
        addFiles(paneKey, files);
      }}
    >
      {!settings && !making && <Sky look={look} strip={chatting} />}
      {settings && <SettingsView />}
      {!settings && <BotBar paneKey={paneKey} />}
      <FindBar paneKey={paneKey} />
      <Thread paneKey={paneKey} />
      <section className="home">
        <SetupCard paneKey={paneKey} />
        {!chatting && <BotHero paneKey={paneKey} />}
        <Tasks paneKey={paneKey} />
        <Queue paneKey={paneKey} />
        <AgentsPill paneKey={paneKey} />
        <Composer paneKey={paneKey} drop={drop} />
        {!chatting && !making && <Resume paneKey={paneKey} />}
      </section>
    </main>
  );
}

export function Pane({ paneKey, style }: { paneKey: number; style?: CSSProperties }) {
  const look = usePaneLook(paneKey);
  const split = useLayout((s) => !("leaf" in s.tree));
  const title = usePane(paneKey, (p) => p.title);
  const project = usePane(paneKey, (p) => (p.mode === "code" && p.project ? p.project.name : ""));

  // Esc stops a streaming reply, but only when it has nothing else to close first: the menus
  // take their Esc in the capture phase and stop it there.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A pane off the split is drawn only as the team view's chat, the one on screen then.
      const mine = hasKeys(layout.getState(), paneKey);
      if (e.key !== "Escape" || !mine) return;
      const p = getPane(paneKey);
      const s = ui.getState();
      // An open <dialog> (the image viewer) closes itself on Esc; the reply keeps going.
      if (document.querySelector("dialog[open]")) return;
      if (p?.making && !p.chatting && !p.draft) return setPane(paneKey, { making: null });
      if (!p || !getEntry(p.conv)?.busy || (paneKey === 0 && s.settings) || s.searchOpen) return;
      stopReply(paneKey);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [paneKey]);

  return (
    <div className="pane" data-key={paneKey} data-agent={look} data-pane={paneKey || undefined} style={style}>
      {paneKey !== 0 && <PaneBar paneKey={paneKey} />}
      {/* In a split the window's title bar is shared, so the first pane gets its own header. */}
      {paneKey === 0 && split && (
        <div className="pane-head" aria-hidden="true">
          <span className="ph-title">{title ?? t.common.newChat}</span>
          <span className="ph-project">{project}</span>
        </div>
      )}
      <div className="pane-body">
        <Main paneKey={paneKey} />
        <BotPanel paneKey={paneKey} />
        <Dock paneKey={paneKey} />
      </div>
    </div>
  );
}
