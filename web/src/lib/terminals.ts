// The terminal tab: xterm.js in front of shells that Rust runs in pseudo-terminals (src/term.rs).
// Each conversation has its own terminals, as tabs, opened in its folder (home in Chat mode). They
// are the user's own shells and no agent sees them. The xterm instances outlive the panel that
// shows them, so switching chats or tabs keeps every shell's screen.
import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { createStore } from "zustand/vanilla";
import { invoke, listen } from "./api";
import { copyText } from "./format";
import { t } from "./i18n";

type Shell = { term: Terminal; fit: FitAddon; host: HTMLDivElement; dead: boolean; key: string };
type TabSet = { ids: number[]; active: number; next: number };

const shells = new Map<string, Shell>(); // "<conversation>#<n>" -> shell

let xterm: typeof import("./xterm") | null = null;
let loading: Promise<void> | null = null;
/** Brings xterm in; safe to call early (pointing at the panel's button) and more than once. */
export function loadTerminals(): Promise<void> {
  loading ??= Promise.all([
    import("./xterm"),
    // A canvas draws with what is loaded and keeps each glyph it drew, so both files of the font
    // come first: the second one has the box lines every TUI starts with.
    document.fonts.load('12px "Geist Mono"', "a─").catch(() => {}),
  ]).then(
    ([m]) => {
      xterm = m;
    },
    (e) => {
      loading = null; // the next try starts over
      throw e;
    },
  );
  return loading;
}
// What each panel asked to see while xterm was on its way: only the last request counts.
const waiting = new Map<HTMLElement, { conv: string; cwd: string | null; focus: boolean }>();
/** conversation key -> its tabs; a store so the tab bar redraws. */
export const termSets = createStore<Record<string, TabSet>>(() => ({}));
/** Shells that ended, so the panel can offer to open them again. */
export const deadShells = createStore<Record<string, true>>(() => ({}));

export const shellKey = (conv: string, n: number) => `${conv}#${n}`;

export function tabSet(conv: string): TabSet {
  const s = termSets.getState()[conv];
  if (s) return s;
  const fresh = { ids: [1], active: 1, next: 2 };
  termSets.setState({ [conv]: fresh });
  return fresh;
}
const putSet = (conv: string, s: TabSet) => termSets.setState({ [conv]: { ...s } });
export const currentShell = (conv: string) => shellKey(conv, tabSet(conv).active);

const decode = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

function theme(from: Element) {
  const css = getComputedStyle(from);
  const get = (name: string) => css.getPropertyValue(name).trim();
  return {
    background: get("--bg"),
    foreground: get("--text"),
    cursor: get("--accent"),
    // xterm can't parse color-mix; a registered colour reads back as `rgb(r, g, b)`.
    selectionBackground: get("--text").replace(/^rgb\((.*)\)$/, "rgba($1, 0.3)"),
  };
}

function make(
  key: string,
  container: HTMLElement,
  { Terminal, FitAddon, CanvasAddon }: NonNullable<typeof xterm>,
): Shell {
  const host = document.createElement("div");
  host.className = "term-host";
  container.append(host);
  const term = new Terminal({
    fontFamily: '"Geist Mono", ui-monospace, monospace',
    fontSize: 12,
    cursorBlink: true,
    scrollback: 5000,
    theme: theme(container),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(host);
  // The DOM renderer injects <style> elements, which the app's CSP refuses; the canvas one draws
  // without them.
  term.loadAddon(new CanvasAddon());
  // URLs in the output open in the browser on click (xterm underlines them on hover, so they
  // look clickable; a drag still selects). Matched per row: a URL wrapped onto the next row is not.
  term.registerLinkProvider({
    provideLinks(y, done) {
      const line = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? "";
      const links = [...line.matchAll(/https?:\/\/[^\s"'<>]*[^\s"'<>.,;:)]/g)].map((m) => ({
        text: m[0],
        range: { start: { x: (m.index ?? 0) + 1, y }, end: { x: (m.index ?? 0) + m[0].length, y } },
        activate: (_e: MouseEvent, url: string) => {
          invoke("open_url", { url }).catch(() => {});
        },
      }));
      done(links.length ? links : undefined);
    },
  });
  // `key` changes once, when a new conversation gets its id (rekey).
  const shell: Shell = { term, fit, host, dead: false, key };
  term.onData((data) => {
    if (!shell.dead) invoke("term_write", { key: shell.key, data });
  });
  term.onResize(({ cols, rows }) => invoke("term_resize", { key: shell.key, cols, rows }));
  term.attachCustomKeyEventHandler((e) => {
    if (e.ctrlKey && e.key === "`") return false; // the panel's shortcut, not a NUL for the shell
    if (e.ctrlKey && e.key === "Tab") return false; // the way out: the shell keeps the plain Tab
    // Ctrl+C copies when there is a selection and is the interrupt otherwise.
    if (e.type === "keydown" && e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "c" && term.hasSelection()) {
      copyText(term.getSelection());
      term.clearSelection();
      return false;
    }
    return true;
  });
  shells.set(key, shell);
  return shell;
}

/** Shows the active shell of `conv` inside `container`, starting it if needed. */
export function showShell(conv: string, container: HTMLElement, cwd: string | null, focus: boolean) {
  if (!xterm) {
    waiting.set(container, { conv, cwd, focus: focus || !!waiting.get(container)?.focus });
    loadTerminals().then(
      () => {
        const w = waiting.get(container);
        waiting.delete(container);
        if (w && container.isConnected) showShell(w.conv, container, w.cwd, w.focus);
      },
      (e) => {
        console.error(e);
        const w = waiting.get(container);
        waiting.delete(container);
        // Shown as ended, so the panel offers to open it again: that is the retry.
        if (w) deadShells.setState({ [currentShell(w.conv)]: true });
      },
    );
    return;
  }
  const key = currentShell(conv);
  // Only this panel's own shells: another pane's panel shows its own.
  for (const [k, s] of shells) if (s.host.parentElement === container) s.host.hidden = k !== key;
  let shell = shells.get(key);
  const fresh = !shell;
  shell ??= make(key, container, xterm);
  // The panel that shows it may be another pane's: the host moves with it.
  if (shell.host.parentElement !== container) container.append(shell.host);
  shell.host.hidden = false;
  shell.fit.fit();
  if (fresh || shell.dead) {
    const s = shell;
    s.dead = false;
    deadShells.setState((d) => {
      const { [key]: _, ...rest } = d;
      return rest;
    }, true);
    s.term.reset();
    invoke("term_open", { key, cwd, cols: s.term.cols, rows: s.term.rows }).catch((e) => s.term.write(`\r\n${e}\r\n`));
  }
  if (focus) shell.term.focus();
}

export function hideShells(container: HTMLElement) {
  waiting.delete(container);
  for (const s of shells.values()) if (s.host.parentElement === container) s.host.hidden = true;
}

export function fitShell(conv: string) {
  const s = shells.get(currentShell(conv));
  if (s && !s.host.hidden && s.host.offsetWidth) s.fit.fit();
}
export function focusShell(conv: string) {
  const shell = shells.get(currentShell(conv));
  if (shell) return shell.term.focus();
  for (const w of waiting.values()) if (w.conv === conv) w.focus = true;
}

export function pickTab(conv: string, n: number) {
  putSet(conv, { ...tabSet(conv), active: n });
}
export function addTab(conv: string) {
  const s = tabSet(conv);
  putSet(conv, { ids: [...s.ids, s.next], active: s.next, next: s.next + 1 });
}

function dropShell(key: string) {
  const s = shells.get(key);
  if (s) {
    s.term.dispose();
    s.host.remove();
    shells.delete(key);
  }
  // A new tab may reuse this number: it must not start out marked as ended.
  deadShells.setState(({ [key]: _, ...rest }) => rest, true);
  invoke("term_close", { key }).catch(() => {});
}

// Closing the last tab leaves a fresh shell: the tab is still the terminal.
export function closeTab(conv: string, n: number) {
  const s = tabSet(conv);
  const i = s.ids.indexOf(n);
  if (i < 0) return;
  dropShell(shellKey(conv, n));
  const ids = s.ids.filter((x) => x !== n);
  let next = s.next;
  if (!ids.length) ids.push(next++);
  const active = s.active === n ? ids[Math.min(i, ids.length - 1)] : s.active;
  putSet(conv, { ids, active, next });
}

/** Closing a conversation, or a new chat that never started, ends its shells. */
export function dropTerms(conv: string) {
  for (const [el, w] of waiting) if (w.conv === conv) waiting.delete(el);
  const s = termSets.getState()[conv];
  if (!s) return;
  for (const n of s.ids) dropShell(shellKey(conv, n));
  termSets.setState((all) => {
    const { [conv]: _, ...rest } = all;
    return rest;
  }, true);
}

/** The first message gives a new conversation its id; its terminals follow. */
export function rekeyTerms(from: string, to: string) {
  for (const w of waiting.values()) if (w.conv === from) w.conv = to;
  const all = termSets.getState();
  const s = all[from];
  if (!s || all[to]) return;
  const { [from]: _, ...rest } = all;
  termSets.setState({ ...rest, [to]: s }, true);
  for (const n of s.ids) {
    const a = shellKey(from, n);
    const b = shellKey(to, n);
    const sh = shells.get(a);
    if (!sh) continue;
    shells.delete(a);
    shells.set(b, sh);
    sh.key = b;
    invoke("term_rekey", { from: a, to: b }).catch(() => {});
  }
}

export function startTerminals() {
  const offs = [
    listen<{ key: string; data: string }>("term", ({ key, data }) => shells.get(key)?.term.write(decode(data))),
    listen<string>("term-exit", (key) => {
      const s = shells.get(key);
      if (!s) return;
      s.dead = true;
      s.term.write(`\r\n\x1b[2m${t.term.ended}\x1b[0m\r\n`);
      deadShells.setState({ [key]: true });
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
