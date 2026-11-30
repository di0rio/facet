// The terminal tab: xterm.js in front of a shell that Rust runs in a pseudo-terminal
// (src/term.rs), one per conversation. It is the user's own shell and no agent sees it.
// Uses globals from app.js and dock.js.
"use strict";

const termPane = $("#pane-term");
const terms = new Map(); // key -> { term, fit, host, dead }

const termKey = () => openId ?? "draft";

function termTheme() {
  const css = getComputedStyle(root);
  const get = (name) => css.getPropertyValue(name).trim();
  return {
    background: get("--sidebar") || "#131314",
    foreground: get("--fg") || "#e3e3e3",
    cursor: get("--primary") || "#e3e3e3",
    selectionBackground: "rgba(160, 160, 160, .3)",
  };
}

const decode = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

function makeTerm(key) {
  const host = make("div", "term-host");
  termPane.append(host);
  const term = new Terminal({
    fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace',
    fontSize: 12.5,
    cursorBlink: true,
    scrollback: 5000,
    theme: termTheme(),
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(host);
  // The DOM renderer injects <style> elements, which the app's CSP refuses; the canvas one draws
  // without them.
  term.loadAddon(new CanvasAddon.CanvasAddon());
  // `key` can change once, when a new conversation gets its id (termRekey).
  const entry = { term, fit, host, dead: false, key };
  term.onData((data) => { if (!entry.dead) invoke("term_write", { key: entry.key, data }); });
  term.onResize(({ cols, rows }) => invoke("term_resize", { key: entry.key, cols, rows }));
  term.attachCustomKeyEventHandler((e) => {
    if (e.ctrlKey && e.key === "`") return false; // the panel's shortcut, not a NUL for the shell
    // Ctrl+C copies when there is a selection and is the interrupt otherwise.
    if (e.type === "keydown" && e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "c" && term.hasSelection()) {
      copyText(term.getSelection());
      term.clearSelection();
      return false;
    }
    return true;
  });
  terms.set(key, entry);
  return entry;
}

function showTerm(focus = false) {
  const key = termKey();
  for (const [k, t] of terms) t.host.hidden = k !== key;
  let entry = terms.get(key);
  const fresh = !entry;
  entry ??= makeTerm(key);
  entry.host.hidden = false;
  termPane.classList.remove("ended");
  entry.fit.fit();
  if (fresh || entry.dead) {
    entry.dead = false;
    entry.term.reset();
    invoke("term_open", {
      key,
      cwd: codeState.mode === "code" ? dockDir() : null,
      cols: entry.term.cols,
      rows: entry.term.rows,
    }).catch((e) => entry.term.write(`\r\n${e}\r\n`));
  }
  termPane.classList.toggle("ended", entry.dead);
  if (focus) entry.term.focus();
}

function hideTerms() {
  for (const t of terms.values()) t.host.hidden = true;
}

// Closing a conversation, or a new chat that never started, ends its shell.
function termDrop(key) {
  const t = terms.get(key);
  if (!t) return;
  t.term.dispose();
  t.host.remove();
  terms.delete(key);
  invoke("term_close", { key }).catch(() => {});
}

// The first message gives a new conversation its id; its terminal follows.
function termRekey(to) {
  const t = terms.get("draft");
  if (!t || terms.has(to)) return;
  terms.delete("draft");
  terms.set(to, t);
  t.key = to;
  invoke("term_rekey", { from: "draft", to }).catch(() => {});
}

listen("term", ({ payload }) => terms.get(payload.key)?.term.write(decode(payload.data)));
listen("term-exit", ({ payload }) => {
  const entry = terms.get(payload);
  if (!entry) return;
  entry.dead = true;
  entry.term.write(`\r\n\x1b[2m${t.term.ended}\x1b[0m\r\n`);
  if (payload === termKey() && dockState.tab === "term") termPane.classList.add("ended");
});

$("#term-restart").addEventListener("click", () => showTerm(true));
new ResizeObserver(() => {
  const t = terms.get(termKey());
  if (t && !t.host.hidden && termPane.offsetWidth) t.fit.fit();
}).observe(termPane);

// Keys typed in the terminal belong to the shell: the app's shortcuts (Esc stops a reply, Ctrl+B
// hides the sidebar...) must not see them. Ctrl+` stays the way out.
termPane.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key === "`") return;
  e.stopPropagation();
});
