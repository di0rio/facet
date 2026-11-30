// Right panel: the project's files and what changed in them (src/workspace.rs). Read-only, and
// it never talks to a model. Uses globals from app.js and code.js.
"use strict";

const dock = $("#dock");
const dockBtn = $("#dock-toggle");
const filesTree = $("#files-tree");
const filesQ = $("#files-q");
const changesList = $("#changes-list");
const changesCount = $("#changes-count");
const panes = { files: $("#pane-files"), changes: $("#pane-changes"), term: $("#pane-term") };

const dockState = {
  // The user's choice; the panel also needs a folder. It floats over the chat on narrow windows (see
  // dock.css), so it does not start open there.
  wanted: store.get("facet.dock") === "open" && innerWidth > 860,
  tab: store.get("facet.dockTab") ?? "files",
  expanded: new Set(), // folders open in the tree
  openDiffs: new Set(), // changed files whose diff is showing
};

// Folder the panel reads: the worktree or project of the conversation on screen.
const dockDir = () => (codeState.mode === "code" ? codeState.dir : null);
const tabAvailable = (tab) => (tab === "term" ? true : !!dockDir());
const dockVisible = () => !dock.hidden;

// ---------- Files: one list per folder, shared with the @ picker
let filesCache = null; // { dir, list: Promise<string[]> }
function workspaceFiles() {
  const dir = dockDir();
  if (!dir) return Promise.resolve([]);
  if (filesCache?.dir !== dir) filesCache = { dir, list: invoke("ws_files", { dir }).catch(() => []) };
  return filesCache.list;
}

// Fuzzy match: the query's letters in order, rewarding runs and word starts and the file name.
function fuzzy(q, path) {
  q = q.toLowerCase();
  const t = path.toLowerCase();
  let qi = 0, score = 0, last = -2;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue;
    score += 1 + (last === i - 1 ? 3 : 0) + (i === 0 || "/._-".includes(t[i - 1]) ? 4 : 0);
    last = i;
    qi++;
  }
  if (qi < q.length) return -1;
  return score + (t.slice(t.lastIndexOf("/") + 1).includes(q) ? 10 : 0) - t.length * 0.05;
}

function buildTree(paths) {
  const root = { name: "", path: "", dirs: new Map(), files: [] };
  for (const p of paths) {
    const parts = p.split("/");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      if (!node.dirs.has(part)) node.dirs.set(part, { name: part, path: `${node.path}${part}/`, dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push({ name: parts.at(-1), path: p });
  }
  return root;
}

function fileRow(f, depth, label) {
  const row = make("button", "ws-row");
  row.type = "button";
  row.style.paddingLeft = `${8 + depth * 14}px`;
  row.dataset.path = f.path;
  row.dataset.tip = `${f.path}\nClique para mencionar na mensagem`;
  row.append(icon("i-file"), make("span", "ws-name", label ?? f.name));
  return row;
}

// Children are only built when a folder opens, so a big repo costs nothing until it is browsed.
function renderDir(node, depth, into) {
  for (const d of [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const row = make("button", "ws-row ws-dir");
    row.type = "button";
    row.style.paddingLeft = `${8 + depth * 14}px`;
    const chev = icon("i-chevron");
    chev.classList.add("chev");
    row.append(chev, icon("i-folder"), make("span", "ws-name", d.name));
    const kids = make("div");
    const open = dockState.expanded.has(d.path);
    row.setAttribute("aria-expanded", String(open));
    if (open) renderDir(d, depth + 1, kids);
    row.addEventListener("click", () => {
      const now = row.getAttribute("aria-expanded") !== "true";
      row.setAttribute("aria-expanded", String(now));
      if (now) {
        dockState.expanded.add(d.path);
        renderDir(d, depth + 1, kids);
      } else {
        dockState.expanded.delete(d.path);
        kids.replaceChildren();
      }
    });
    into.append(row, kids);
  }
  for (const f of node.files.sort((a, b) => a.name.localeCompare(b.name))) into.append(fileRow(f, depth));
}

async function loadFiles() {
  const dir = dockDir();
  const list = await workspaceFiles();
  if (dir !== dockDir()) return;
  const q = filesQ.value.trim();
  if (!list.length) return filesTree.replaceChildren(make("div", "dock-empty", "Nenhum arquivo encontrado."));
  if (q) {
    const hits = list.map((p) => [fuzzy(q, p), p]).filter((h) => h[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, 200);
    return filesTree.replaceChildren(...(hits.length ? hits.map(([, p]) => fileRow({ path: p }, 0, p)) : [make("div", "dock-empty", "Nada encontrado.")]));
  }
  const box = document.createDocumentFragment();
  renderDir(buildTree(list), 0, box);
  filesTree.replaceChildren(box);
}

filesQ.addEventListener("input", loadFiles);
filesTree.addEventListener("click", (e) => {
  const row = e.target.closest(".ws-row[data-path]");
  if (row && typeof addMention === "function") addMention(row.dataset.path);
});

// ---------- Changes
const KIND_NAME = { M: "modificado", A: "novo", D: "apagado", R: "renomeado", U: "em conflito", "?": "não rastreado" };

function diffBlock(text) {
  const pre = make("pre", "ws-diff");
  const code = make("code", "hljs");
  if (!text.trim()) code.textContent = "Sem diferenças em texto (talvez só o modo do arquivo).";
  else code.innerHTML = hljs.highlight(text, { language: "diff", ignoreIllegals: true }).value; // hljs escapes the source
  pre.append(code);
  return pre;
}

async function fillDiff(box, c) {
  const dir = dockDir();
  let text;
  try { text = await invoke("ws_diff", { dir, path: c.path, untracked: c.kind === "?" }); } catch (e) { text = String(e); }
  if (dir === dockDir() && box.isConnected) box.replaceChildren(diffBlock(text));
}

function setCount(n) {
  changesCount.hidden = !n;
  changesCount.textContent = String(n);
}

async function loadChanges() {
  const dir = dockDir();
  let list;
  try { list = await invoke("ws_status", { dir }); } catch (e) {
    setCount(0);
    return changesList.replaceChildren(make("div", "dock-empty", /not a git repository/i.test(String(e)) ? "Essa pasta não é um repositório git." : String(e)));
  }
  if (dir !== dockDir()) return;
  setCount(list.length);
  if (!list.length) return changesList.replaceChildren(make("div", "dock-empty", "Nenhuma mudança."));
  changesList.replaceChildren(...list.map((c) => {
    const item = make("div", "ws-change");
    const row = make("button", "ws-row");
    row.type = "button";
    const kind = make("span", "ws-kind", c.kind);
    kind.dataset.k = c.kind;
    kind.dataset.tip = KIND_NAME[c.kind] ?? "";
    const slash = c.path.lastIndexOf("/");
    row.append(kind, make("span", "ws-name", c.path.slice(slash + 1)));
    if (slash >= 0) row.append(make("span", "ws-dim", c.path.slice(0, slash)));
    const box = make("div");
    const open = dockState.openDiffs.has(c.path);
    row.setAttribute("aria-expanded", String(open));
    if (open) fillDiff(box, c);
    row.addEventListener("click", () => {
      const now = row.getAttribute("aria-expanded") !== "true";
      row.setAttribute("aria-expanded", String(now));
      if (now) {
        dockState.openDiffs.add(c.path);
        box.replaceChildren(make("div", "ws-note", "Carregando…"));
        fillDiff(box, c);
      } else {
        dockState.openDiffs.delete(c.path);
        box.replaceChildren();
      }
    });
    item.append(row, box);
    return item;
  }));
}

// ---------- Panel state
function setTab(tab, focus = false) {
  dockState.tab = tab;
  store.set("facet.dockTab", tab);
  for (const b of dock.querySelectorAll(".dock-tabs [data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  for (const [name, pane] of Object.entries(panes)) pane.hidden = name !== tab;
  if (tab === "term") showTerm(focus);
  else hideTerms();
  refreshNow();
}

function refreshNow() {
  if (!dockVisible() || dockState.tab === "term") return;
  filesCache = null; // the agent may have created or removed files
  if (dockState.tab === "files") loadFiles();
  else if (dockState.tab === "changes") loadChanges();
  // The badge counts even while the other tab is showing.
  if (dockState.tab !== "changes") {
    invoke("ws_status", { dir: dockDir() }).then((l) => setCount(l.length)).catch(() => setCount(0));
  }
}

// Agent turns end and tools finish in bursts: one refresh after the burst.
let refreshTimer = 0;
function dockRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refreshNow, 400);
}

let shownDir = null;
// Called whenever the mode, the folder or the conversation changes.
function dockSync() {
  const tabs = ["files", "changes", "term"].filter(tabAvailable);
  dockBtn.hidden = !tabs.length;
  for (const b of dock.querySelectorAll(".dock-tabs [data-tab]")) b.hidden = !tabAvailable(b.dataset.tab);
  const show = dockState.wanted && tabs.length > 0;
  dock.hidden = !show;
  dockBtn.setAttribute("aria-expanded", String(show));
  dockBtn.setAttribute("aria-label", show ? "Fechar painel lateral" : "Abrir painel lateral");
  if (!show) return;
  if (!tabs.includes(dockState.tab)) dockState.tab = tabs[0];
  if (shownDir !== dockDir()) {
    shownDir = dockDir();
    filesQ.value = "";
    dockState.expanded.clear();
    dockState.openDiffs.clear();
  }
  setTab(dockState.tab);
}

dockBtn.addEventListener("click", () => {
  dockState.wanted = !dockState.wanted;
  store.set("facet.dock", dockState.wanted ? "open" : "closed");
  dockSync();
});
// Ctrl+` opens the terminal, or closes the panel when the terminal is what it shows.
document.addEventListener("keydown", (e) => {
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.key !== "`") return;
  e.preventDefault();
  if (dockVisible() && dockState.tab === "term") dockState.wanted = false;
  else {
    dockState.wanted = true;
    dockState.tab = "term";
  }
  store.set("facet.dock", dockState.wanted ? "open" : "closed");
  dockSync();
  if (dockVisible()) terms.get(termKey())?.term.focus();
});
dock.querySelector(".dock-tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (b) setTab(b.dataset.tab, true);
});
window.addEventListener("focus", dockRefresh); // edits made outside the app

// ---------- Width: drag the left edge, remembered
const DOCK_MIN = 280;
function setDockWidth(px) {
  const max = Math.max(DOCK_MIN, app.clientWidth - 360);
  const w = Math.round(Math.min(max, Math.max(DOCK_MIN, px)));
  dock.style.setProperty("--dock-w", `${w}px`);
  return w;
}
{
  const saved = Number(store.get("facet.dockWidth"));
  if (saved) setDockWidth(saved);
  const handle = $("#dock-resize");
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    app.classList.add("resizing");
    const right = app.getBoundingClientRect().right;
    let x = e.clientX;
    const move = (ev) => { x = ev.clientX; setDockWidth(right - x); };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      app.classList.remove("resizing");
      store.set("facet.dockWidth", String(setDockWidth(right - x)));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  });
  handle.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = (e.shiftKey ? 40 : 16) * (e.key === "ArrowLeft" ? 1 : -1);
    store.set("facet.dockWidth", String(setDockWidth(dock.offsetWidth + step)));
  });
}
