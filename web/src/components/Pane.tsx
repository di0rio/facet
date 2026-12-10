// One pane: its chat (thread, home, composer), its own side panel and, past the first pane, its
// own header. Pane 0 also holds the settings view and the glyph field: one of each per window.
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx, reduceMotion } from "../lib/format";
import { startGlyphs } from "../lib/glyphs";
import { m, t } from "../lib/i18n";
import { prefs } from "../lib/storage";
import { focusPane, stopReply } from "../state/actions";
import { addFiles } from "../state/attach";
import { getEntry } from "../state/chats";
import { useCatalog, useEntry, useLayout, usePane, useUi } from "../state/hooks";
import { getPane, layout } from "../state/panes";
import { useSignal } from "../state/signals";
import { ui } from "../state/ui";
import { Composer } from "./composer/Composer";
import { Dock } from "./dock/Dock";
import { HomeCards } from "./home/HomeCards";
import { Queue } from "./home/Queue";
import { SetupCard } from "./home/Setup";
import { Settings } from "./settings/Settings";
import { PaneBar } from "./TitleBar";
import { AgentsPill, Thread } from "./thread/Thread";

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
  const back = usePane(paneKey, (p) => p.back);
  const conv = usePane(paneKey, (p) => p.conv);
  const settings = useUi((s) => s.settings) && paneKey === 0;
  const queueLen = useEntry(conv, (e) => e?.queue.length ?? 0);
  const main = useRef<HTMLElement>(null);
  const glyphs = useRef<HTMLCanvasElement>(null);
  const [drop, setDrop] = useState(false);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    if (paneKey === 0 && glyphs.current) startGlyphs(glyphs.current);
  }, [paneKey]);

  // Room for the wide quota card is the pane's own width, not the window's.
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWide(el.clientWidth > 900));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // FLIP: the composer jumps between the middle of the home and the bottom of the chat (or moves
  // when the queue appears); play that jump backwards from where it was. Opening a saved chat or
  // going back home has nothing to fly from (`back` and the instant signal skip it).
  const last = useRef<DOMRect | null>(null);
  const anim = useRef<Animation | null>(null);
  const instant = useRef(false);
  useSignal(paneKey, "instant", () => {
    instant.current = true;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the composer moves when these change
  useLayoutEffect(() => {
    const composer = main.current?.querySelector<HTMLElement>(".composer");
    if (!composer) return;
    const first = last.current;
    anim.current?.cancel();
    anim.current = null;
    const now = composer.getBoundingClientRect();
    last.current = now;
    if (!first || instant.current || back || reduceMotion()) {
      instant.current = false;
      return;
    }
    const dx = first.left - now.left;
    const dy = first.top - now.top;
    if (!dx && !dy) return;
    anim.current = composer.animate(
      { translate: [`${dx}px ${dy}px`, "0 0"] },
      { duration: 420, easing: "cubic-bezier(.22, 1, .36, 1)" },
    );
  }, [chatting, queueLen, back]);

  // Native file drops are off (dragDropEnabled), so the page gets them. Files dropped anywhere on
  // the chat are attached, not only on the composer: the thread is the big target people aim at.
  const hasFiles = (e: React.DragEvent) => !!dragged || [...(e.dataTransfer?.types ?? [])].includes("Files");
  return (
    <main
      ref={main}
      className={cx("main", chatting && "chatting", settings && "settings", back && "back")}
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
      {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a decorative canvas that never takes focus */}
      {paneKey === 0 && <canvas id="glyphs" ref={glyphs} className="aura" aria-hidden="true" />}
      {paneKey === 0 && settings && <Settings />}
      <Thread paneKey={paneKey} />
      <section className="home">
        <div className="greet">
          <span>{m("Hello")}</span>
        </div>
        <h1 className="hero">{m("How can I help?")}</h1>
        <SetupCard paneKey={paneKey} />
        {paneKey === 0 && <HomeCards paneWide={wide} />}
        <Queue paneKey={paneKey} />
        <AgentsPill paneKey={paneKey} />
        <Composer paneKey={paneKey} drop={drop} />
      </section>
    </main>
  );
}

export function Pane({ paneKey, style }: { paneKey: number; style?: CSSProperties }) {
  const look = usePaneLook(paneKey);
  const [ultra, setUltra] = useState(false);
  const split = useLayout((s) => !("leaf" in s.tree));
  const title = usePane(paneKey, (p) => p.title);
  const project = usePane(paneKey, (p) => (p.mode === "code" && p.project ? p.project.name : ""));
  useSignal(paneKey, "ultra", (on) => setUltra(!!on));

  // Esc stops a streaming reply, but only when it has nothing else to close first: the menus
  // take their Esc in the capture phase and stop it there.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || layout.getState().focused !== paneKey) return;
      const p = getPane(paneKey);
      const s = ui.getState();
      // An open <dialog> (the image viewer) closes itself on Esc; the reply keeps going.
      if (document.querySelector("dialog[open]")) return;
      if (!p || !getEntry(p.conv)?.busy || (paneKey === 0 && s.settings) || s.searchOpen) return;
      stopReply(paneKey);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [paneKey]);

  return (
    <div
      className="pane"
      data-key={paneKey}
      data-agent={look}
      data-pane={paneKey || undefined}
      data-ultra={ultra ? "" : undefined}
      style={style}
    >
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
        <Dock paneKey={paneKey} />
      </div>
    </div>
  );
}
