// The terminal tab: xterm.js in front of shells that Rust runs in pseudo-terminals
// (src/term.rs). Each conversation has its own terminals, as tabs, opened in its folder (home in
// Chat mode). They are the user's own shells and no agent sees them.
// Uses globals from app.js and dock.js.
"use strict";

const termPane = $("#pane-term");
const terms = new Map(); // shell key ("<conversation>#<n>") -> { term, fit, host, dead, key }
const termSets = new Map(); // conversation key -> { ids: [n...], active: n, next }
const termBar = make("div", "term-bar");
termBar.setAttribute("role", "tablist");
termBar.setAttribute("aria-label", t.term.tabs);
termPane.prepend(termBar);

const termKey = () => openId ?? "draft";
const shellKey = (conv, n) => `${conv}#${n}`;

function termSet(conv = termKey()) {
  let s = termSets.get(conv);
  if (!s) {
    s = { ids: [1], active: 1, next: 2, claude: new Set() }; // claude: tabs running `claude`
    termSets.set(conv, s);
  }
  return s;
}

// The shell on screen for the conversation on screen.
const currentShell = () => shellKey(termKey(), termSet().active);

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
  // `key` changes once, when a new conversation gets its id (termRekey).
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

function renderTermBar() {
  const s = termSet();
  const kids = s.ids.map((n, i) => {
    const tab = make("div", "term-tab");
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(n === s.active));
    const pick = make("button", "term-pick", s.claude.has(n) ? t.term.claude : t.term.tab({ n: i + 1 }));
    pick.type = "button";
    pick.addEventListener("click", () => {
      s.active = n;
      showTerm(true);
    });
    const close = make("button", "term-x");
    close.type = "button";
    close.setAttribute("aria-label", t.term.close({ n: i + 1 }));
    close.dataset.tip = t.term.closeTip;
    close.innerHTML = '<svg><use href="#w-close"/></svg>';
    close.addEventListener("click", () => closeTerm(n));
    tab.append(pick, close);
    return tab;
  });
  const add = make("button", "term-add");
  add.type = "button";
  add.setAttribute("aria-label", t.term.add);
  add.dataset.tip = t.term.add;
  add.innerHTML = '<svg><use href="#i-plus"/></svg>';
  add.addEventListener("click", () => addTerm());
  // The interactive `claude` in a tab: it counts against the plan like the terminal does,
  // where Facet's own `claude -p` is reported as the SDK (issue #29).
  const cc = make("button", "term-claude");
  cc.type = "button";
  cc.innerHTML = '<svg class="glyph"><use href="#g-claude"/></svg>';
  cc.append(t.term.claude);
  cc.dataset.tip = t.term.claudeTip;
  cc.addEventListener("click", () => addTerm(true));
  // Code mode only: in Chat the terminal opens in the home folder, no place for an agent.
  cc.hidden = codeState.mode !== "code";
  termBar.replaceChildren(...kids, add, cc);
}

function showTerm(focus = false) {
  const key = currentShell();
  for (const [k, e] of terms) e.host.hidden = k !== key;
  renderTermBar();
  let entry = terms.get(key);
  const fresh = !entry;
  entry ??= makeTerm(key);
  entry.host.hidden = false;
  termPane.classList.remove("ended");
  entry.fit.fit();
  if (fresh || entry.dead) {
    entry.dead = false;
    entry.term.reset();
    const cwd = codeState.mode === "code" ? dockDir() : null;
    const size = { cols: entry.term.cols, rows: entry.term.rows };
    const started = termSet().claude.has(termSet().active)
      ? invoke("term_claude", {
        key,
        ...size,
        opts: {
          ...setupOpts(),
          cwd,
          model: pickedModel("claude") || null,
          effort: pickedEffort("claude") || null,
          account: pickedAccount("claude"),
        },
      })
      : invoke("term_open", { key, cwd, ...size });
    started.catch((e) => entry.term.write(`\r\n${e}\r\n`));
  }
  termPane.classList.toggle("ended", entry.dead);
  if (focus) entry.term.focus();
}

function addTerm(claude = false) {
  const s = termSet();
  s.ids.push(s.next);
  if (claude) s.claude.add(s.next);
  s.active = s.next++;
  showTerm(true);
}

function dropShell(key) {
  const e = terms.get(key);
  if (e) {
    e.term.dispose();
    e.host.remove();
    terms.delete(key);
  }
  invoke("term_close", { key }).catch(() => {});
}

// Closing the last tab leaves a fresh shell: the tab is still the terminal.
function closeTerm(n) {
  const conv = termKey();
  const s = termSet(conv);
  const i = s.ids.indexOf(n);
  if (i < 0) return;
  dropShell(shellKey(conv, n));
  s.ids.splice(i, 1);
  s.claude.delete(n);
  if (!s.ids.length) s.ids.push(s.next++);
  if (s.active === n) s.active = s.ids[Math.min(i, s.ids.length - 1)];
  showTerm(true);
}

function hideTerms() {
  for (const e of terms.values()) e.host.hidden = true;
}

// Closing a conversation, or a new chat that never started, ends its shells.
function termDrop(conv) {
  const s = termSets.get(conv);
  if (!s) return;
  for (const n of s.ids) dropShell(shellKey(conv, n));
  termSets.delete(conv);
}

// The first message gives a new conversation its id; its terminals follow.
function termRekey(to) {
  const s = termSets.get("draft");
  if (!s || termSets.has(to)) return;
  termSets.delete("draft");
  termSets.set(to, s);
  for (const n of s.ids) {
    const from = shellKey("draft", n);
    const key = shellKey(to, n);
    const e = terms.get(from);
    if (!e) continue;
    terms.delete(from);
    terms.set(key, e);
    e.key = key;
    invoke("term_rekey", { from, to: key }).catch(() => {});
  }
}

listen("term", ({ payload }) => terms.get(payload.key)?.term.write(decode(payload.data)));
listen("term-exit", ({ payload }) => {
  const entry = terms.get(payload);
  if (!entry) return;
  entry.dead = true;
  entry.term.write(`\r\n\x1b[2m${t.term.ended}\x1b[0m\r\n`);
  if (payload === currentShell() && dockState.tab === "term") termPane.classList.add("ended");
});

$("#term-restart").addEventListener("click", () => showTerm(true));
new ResizeObserver(() => {
  const e = terms.get(currentShell());
  if (e && !e.host.hidden && termPane.offsetWidth) e.fit.fit();
}).observe(termPane);

// Keys typed in the terminal belong to the shell: the app's shortcuts (Esc stops a reply, Ctrl+B
// hides the sidebar...) must not see them. Ctrl+` stays the way out.
termPane.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key === "`") return;
  e.stopPropagation();
});
