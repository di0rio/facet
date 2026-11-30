// Código mode: project picker, worktree option, tool rows and permission cards. src/code.rs
// does the work (folder picker, git, the permission broker); chat mode never reaches this file's
// state. Uses globals from app.js.
"use strict";

const MAX_PROJECTS = 8;
const codeState = {
  mode: "chat",
  project: null, // { path, name, git }
  worktree: false, // the box in the project menu, for a conversation not started yet
  locked: null, // { project, branch } of the open conversation, once it has one
  dir: null, // where the agent works: the chosen folder, or the conversation's worktree
};

const modeSeg = $("#mode");
const modeThumb = modeSeg.querySelector(".seg-thumb");
const projectWrap = $("#project-wrap");
const projectChip = $("#project-chip");
const projectMenu = $("#project-menu");
const tbProject = $("#tb-project");

// ---------- Recent projects (a view preference: localStorage only)
function recents() {
  try {
    const list = JSON.parse(store.get("facet.projects") ?? "[]");
    return Array.isArray(list) ? list.filter((p) => p && typeof p.path === "string") : [];
  } catch {
    return [];
  }
}
function remember(p) {
  const list = [p, ...recents().filter((r) => r.path !== p.path)].slice(0, MAX_PROJECTS);
  store.set("facet.projects", JSON.stringify(list));
}
function forget(path) {
  store.set("facet.projects", JSON.stringify(recents().filter((r) => r.path !== path)));
}

// ---------- Mode switch
function placeModeThumb() {
  const active = modeSeg.querySelector('[aria-checked="true"]');
  modeThumb.style.width = `${active.offsetWidth}px`;
  modeThumb.style.translate = `${active.offsetLeft}px 0`;
}

function setMode(mode) {
  codeState.mode = mode;
  for (const b of modeSeg.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(b.dataset.mode === mode));
    b.tabIndex = b.dataset.mode === mode ? 0 : -1;
  }
  placeModeThumb();
  setProjectMenu(false);
  renderProject();
}

modeSeg.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b && !chatting()) setMode(b.dataset.mode);
});
modeSeg.addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step || chatting()) return;
  e.preventDefault();
  const radios = [...modeSeg.querySelectorAll("button")];
  const next = radios[(radios.indexOf(document.activeElement) + step + radios.length) % radios.length];
  setMode(next.dataset.mode);
  next.focus();
});

// Like the agent, the mode is fixed once the conversation has started.
function codeLock(on) {
  modeSeg.setAttribute("aria-disabled", String(on));
  if (on) modeSeg.dataset.tip = "O modo fica fixo na conversa. Abra uma nova conversa para trocar.";
  else delete modeSeg.dataset.tip;
  renderProject();
}

// ---------- Project chip and menu
function renderProject() {
  const code = codeState.mode === "code";
  projectWrap.hidden = !code;
  const locked = chatting();
  const p = codeState.project;
  $("#project-name").textContent = p ? p.name : "Escolher pasta";
  projectChip.setAttribute("aria-disabled", String(locked));
  projectChip.classList.toggle("empty", !p);
  const branch = codeState.locked ? codeState.locked.branch : codeState.worktree && p?.git ? "nova worktree" : null;
  const b = $("#project-branch");
  b.hidden = !branch;
  b.querySelector("span").textContent = branch ?? "";
  projectChip.dataset.tip = locked ? (p?.path ?? "") : (p?.path ?? "Escolha a pasta em que o agente vai trabalhar.");
  tbProject.hidden = !(code && p);
  tbProject.textContent = branch ? `${p?.name} · ${branch}` : (p?.name ?? "");
  tbProject.dataset.tip = p?.path ?? "";
  dockSync();
}

const projectOpen = () => projectMenu.hasAttribute("data-open");

function buildProjectMenu() {
  projectMenu.replaceChildren();
  const label = make("div", "menu-label", "Projetos recentes");
  projectMenu.append(label);
  const list = recents();
  if (!list.length) projectMenu.append(make("div", "menu-empty", "Nenhum ainda"));
  for (const r of list) {
    const item = make("button", "menu-item project-item");
    item.type = "button";
    item.dataset.path = r.path;
    item.setAttribute("aria-pressed", String(r.path === codeState.project?.path));
    item.dataset.tip = r.path;
    item.append(make("span", "pi-name", r.name));
    const tick = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    tick.setAttribute("class", "tick");
    tick.innerHTML = '<use href="#i-check"/>';
    item.append(make("span", "grow"), tick);
    projectMenu.append(item);
  }
  projectMenu.append(make("div", "menu-sep"));
  const open = make("button", "menu-item");
  open.type = "button";
  open.dataset.act = "pick";
  open.innerHTML = '<svg><use href="#i-folder"/></svg>';
  open.append("Abrir pasta…");
  projectMenu.append(open);
  const wt = make("button", "menu-item wt-row");
  wt.type = "button";
  wt.dataset.act = "worktree";
  wt.setAttribute("role", "menuitemcheckbox");
  const git = codeState.project?.git === true;
  wt.setAttribute("aria-checked", String(codeState.worktree && git));
  wt.setAttribute("aria-disabled", String(!git));
  wt.dataset.tip = git
    ? "Cria um branch e uma pasta ao lado do repositório; o agente mexe só nela."
    : "Só para pastas que são um repositório git.";
  wt.innerHTML = '<span class="box" aria-hidden="true"><svg><use href="#i-check"/></svg></span>';
  wt.append("Trabalhar numa worktree");
  projectMenu.append(wt);
  wtBox = make("div", "wt-box");
  projectMenu.append(wtBox);
  fillWtBox();
}

// ---------- Setup script of a new worktree (src/setup.rs): run right after it is created
let wtBox = null;
let wtSetup = null; // { project, script, enabled, detected } for the chosen folder

async function loadWtSetup() {
  const project = codeState.project?.path;
  if (!project) return;
  try { wtSetup = { project, ...(await invoke("setup_get", { project })) }; } catch { wtSetup = null; }
  fillWtBox();
}

function saveWtSetup() {
  const { project, script, enabled } = wtSetup;
  invoke("setup_set", { project, script, enabled }).catch((e) => addNotice(String(e)));
}

function fillWtBox() {
  if (!wtBox?.isConnected) return;
  const on = codeState.worktree && codeState.project?.git === true && wtSetup?.project === codeState.project.path;
  wtBox.hidden = !on;
  if (!on) return wtBox.replaceChildren();
  const toggle = make("button", "menu-item wt-row");
  toggle.type = "button";
  toggle.setAttribute("role", "menuitemcheckbox");
  toggle.setAttribute("aria-checked", String(wtSetup.enabled));
  toggle.innerHTML = '<span class="box" aria-hidden="true"><svg><use href="#i-check"/></svg></span>';
  toggle.append("Rodar script de setup na worktree");
  toggle.addEventListener("click", () => {
    wtSetup.enabled = !wtSetup.enabled;
    toggle.setAttribute("aria-checked", String(wtSetup.enabled));
    saveWtSetup();
  });
  const edit = make("div", "setup-edit");
  const ta = make("textarea");
  ta.rows = 3;
  ta.spellcheck = false;
  ta.value = wtSetup.script;
  ta.placeholder = "npm ci";
  ta.setAttribute("aria-label", "Script de setup");
  ta.addEventListener("change", () => {
    wtSetup.script = ta.value;
    saveWtSetup();
  });
  edit.append(ta, make("div", "setup-hint", wtSetup.detected && wtSetup.script
    ? "Detectado nos arquivos do projeto. Um comando por linha; edite se precisar."
    : "Um comando por linha, rodando na worktree nova. A saída aparece na conversa e não vai para o agente."));
  wtBox.replaceChildren(toggle, edit);
}

function setProjectMenu(open) {
  if (open) {
    buildProjectMenu();
    projectMenu.style.transformOrigin = `${projectChip.offsetLeft + projectChip.offsetWidth / 2 - projectMenu.offsetLeft}px 100%`;
    loadWtSetup();
  }
  projectMenu.toggleAttribute("data-open", open);
  projectChip.setAttribute("aria-expanded", String(open));
}

async function useProject(path) {
  try {
    const info = await invoke("project_info", { path });
    codeState.project = info;
    codeState.dir = info.path;
    remember(info);
    if (!info.git) codeState.worktree = false;
  } catch (e) {
    forget(path);
    addNotice(String(e));
  }
  renderProject();
}

async function pickProject() {
  setProjectMenu(false);
  let info;
  try {
    info = await invoke("project_pick");
  } catch (e) {
    return addNotice(String(e));
  }
  if (!info) return;
  codeState.project = info;
  codeState.dir = info.path;
  if (!info.git) codeState.worktree = false;
  remember(info);
  renderProject();
}

projectChip.addEventListener("click", (e) => {
  e.stopPropagation();
  if (projectChip.getAttribute("aria-disabled") !== "true") setProjectMenu(!projectOpen());
});
projectMenu.addEventListener("click", async (e) => {
  const item = e.target.closest(".menu-item");
  if (!item) return;
  if (item.dataset.act === "pick") return pickProject();
  if (item.dataset.act === "worktree") {
    // The menu stays open: it is a checkbox, not a choice.
    if (item.getAttribute("aria-disabled") === "true") return;
    codeState.worktree = !codeState.worktree;
    item.setAttribute("aria-checked", String(codeState.worktree));
    fillWtBox();
    return renderProject();
  }
  setProjectMenu(false);
  await useProject(item.dataset.path);
});
document.addEventListener("click", (e) => {
  if (projectOpen() && !projectMenu.contains(e.target)) setProjectMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && projectOpen()) {
    e.stopPropagation();
    setProjectMenu(false);
    projectChip.focus();
  }
}, true);

// ---------- Hooks used by app.js
// The first message of a Código conversation needs a folder; asking for it is the picker.
function codeReady() {
  if (codeState.mode !== "code" || chatting()) return true;
  if (codeState.project) return true;
  setProjectMenu(true);
  return false;
}
// What `send` passes to Rust. Only the first message of a conversation makes the worktree.
function codeArgs() {
  if (codeState.mode !== "code" || !codeState.project || openId) return null;
  return { project: codeState.project.path, worktree: codeState.worktree && codeState.project.git };
}

// A new conversation starts in Chat again, with the folder remembered in the picker.
function resetCode() {
  codeState.locked = null;
  codeState.dir = codeState.project?.path ?? null;
  pending.length = 0;
  tools.clear();
  setMode("chat");
}

// An opened conversation: its mode and folder show, and nothing can be changed.
function restoreCode(c) {
  const code = c.mode === "code";
  codeState.locked = code ? { project: c.project, branch: c.worktree ? c.branch : null } : null;
  if (code) codeState.project = { path: c.project, name: baseName(c.project), git: !!c.worktree };
  codeState.dir = code ? (c.worktree ?? c.project) : null;
  codeState.worktree = false;
  setMode(code ? "code" : "chat");
}

const baseName = (path) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

async function removeWorktree(id) {
  try {
    await invoke("worktree_remove", { id });
    if (id === openId) codeState.locked = { ...codeState.locked, branch: null };
    addNotice("Worktree removida. O branch continua no repositório.");
    renderProject();
  } catch (e) {
    addNotice(String(e));
  }
}

// ---------- Thread blocks (tool rows, permission cards)
const SVG_NS = "http://www.w3.org/2000/svg";
function icon(id) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<use href="#${id}"/>`;
  return svg;
}
const TOOL_ICONS = {
  read: "i-file", edit: "i-edit", delete: "i-trash", move: "i-edit", search: "i-search",
  execute: "i-terminal", fetch: "i-globe", think: "i-chat", other: "i-tool",
};
const toolIcon = (t) => TOOL_ICONS[t] ?? "i-tool";

// A block goes where the agent was in its reply: the text so far stays above it, and what the
// agent says next streams into a new bubble below.
function insertBlock(node) {
  if (!reply) return thread.append(node);
  if (reply.text) {
    patch(reply.el, reply.text);
    reply.el.classList.remove("streaming");
    reply.el = addMessage("assistant", "");
    reply.el.classList.add("streaming");
    reply.text = "";
  }
  reply.el.before(node);
}

const tools = new Map(); // tool id -> row, for this conversation on screen

function toolRow(ev) {
  let row = tools.get(ev.id);
  if (!row) {
    row = make("div", "tool");
    row.dataset.tool = ev.tool ?? "other";
    const head = make("button", "tool-head");
    head.type = "button";
    head.append(icon(toolIcon(ev.tool)), make("span", "tool-title", ev.title ?? "Ferramenta"), make("i", "tool-dot"));
    const chev = icon("i-chevron");
    chev.classList.add("chev");
    head.append(chev);
    const out = make("pre", "tool-out");
    out.hidden = true;
    row.append(head, out);
    head.addEventListener("click", () => {
      const open = out.hidden;
      out.hidden = !open;
      head.setAttribute("aria-expanded", String(open));
    });
    head.setAttribute("aria-expanded", "false");
    head.disabled = true; // nothing to expand until the tool has output
    tools.set(ev.id, row);
    insertBlock(row);
  }
  return row;
}

function toolEvent(ev) {
  const row = toolRow(ev);
  if (ev.title) row.querySelector(".tool-title").textContent = ev.title;
  if (ev.tool) {
    row.dataset.tool = ev.tool;
    row.querySelector(".tool-head svg use").setAttribute("href", `#${toolIcon(ev.tool)}`);
  }
  if (ev.status) row.dataset.status = ev.status;
  if (ev.output) {
    const out = row.querySelector(".tool-out");
    out.textContent = ev.output;
    row.querySelector(".tool-head").disabled = false;
  }
}

// The worktree's setup script: one row, its output appended as it comes.
const SETUP_TITLE = { running: "Preparando a worktree…", done: "Worktree pronta", failed: "O setup da worktree falhou" };
function setupEvent(ev) {
  const row = toolRow({ id: "setup", title: SETUP_TITLE.running, tool: "execute" });
  if (ev.status) {
    row.dataset.status = ev.status;
    row.querySelector(".tool-title").textContent = SETUP_TITLE[ev.status] ?? SETUP_TITLE.running;
  }
  if (ev.text) {
    const out = row.querySelector(".tool-out");
    out.textContent = (out.textContent + ev.text).slice(-8000);
    row.querySelector(".tool-head").disabled = false;
    out.scrollTop = out.scrollHeight;
  }
}

// ---------- Diff
// One hunk: the lines both sides share at the start and the end are context, whatever sits
// between them is the change. Right for an edit; a rewrite shows as all removed, all added.
function diffRows(oldText, newText) {
  // A file ending in a newline would otherwise end in a phantom empty line.
  const lines = (t) => {
    const l = t ? t.split("\n") : [];
    if (l.at(-1) === "") l.pop();
    return l;
  };
  const a = lines(oldText);
  const b = lines(newText);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const CTX = 3;
  const rows = [];
  for (const line of a.slice(Math.max(0, s - CTX), s)) rows.push([" ", line]);
  for (const line of a.slice(s, a.length - e)) rows.push(["-", line]);
  for (const line of b.slice(s, b.length - e)) rows.push(["+", line]);
  for (const line of a.slice(a.length - e, a.length - e + CTX)) rows.push([" ", line]);
  return rows;
}

function diffView(d) {
  const rows = diffRows(d.old, d.new);
  const added = rows.filter((r) => r[0] === "+").length;
  const removed = rows.filter((r) => r[0] === "-").length;
  const box = make("div", "diff");
  const head = make("button", "diff-head");
  head.type = "button";
  const chev = icon("i-chevron");
  chev.classList.add("chev");
  const counts = make("span", "diff-counts");
  counts.append(make("span", "add", `+${added}`), make("span", "del", `−${removed}`));
  head.append(make("span", "diff-path", d.path), counts, chev);
  const body = make("div", "diff-body");
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", `Alterações em ${d.path}`);
  const MAX = 400;
  for (const [sign, text] of rows.slice(0, MAX)) {
    const r = make("div", `d-row ${sign === "+" ? "add" : sign === "-" ? "del" : "ctx"}`);
    r.append(make("span", "d-sign", sign === "-" ? "−" : sign), make("span", "d-text", text || " "));
    body.append(r);
  }
  if (rows.length > MAX) body.append(make("div", "d-more", `… mais ${rows.length - MAX} linhas`));
  // Short diffs open by themselves; a long one is a click away.
  const open = rows.length <= 30;
  body.hidden = !open;
  head.setAttribute("aria-expanded", String(open));
  head.addEventListener("click", () => {
    body.hidden = !body.hidden;
    head.setAttribute("aria-expanded", String(!body.hidden));
  });
  box.append(head, body);
  return box;
}

// ---------- Permission cards
const pending = []; // { id, card, allow, deny }

const OPTION_LABEL = {
  allow_once: "Permitir",
  allow_always: "Permitir sempre nesta conversa",
  reject_once: "Negar",
  reject_always: "Negar sempre",
};

function settle(entry, label, ok) {
  const i = pending.indexOf(entry);
  if (i >= 0) pending.splice(i, 1);
  const { card } = entry;
  card.classList.add("done");
  card.classList.toggle("ok", ok === true);
  card.classList.toggle("no", ok === false);
  card.querySelector(".perm-actions")?.remove();
  card.removeAttribute("role");
  card.querySelector(".perm-status").textContent = label;
}

function answer(entry, option, label, ok) {
  invoke("permission_answer", { id: entry.id, option: option?.id ?? null });
  settle(entry, label, ok);
  draft.focus({ preventScroll: true });
}

function permissionEvent(ev) {
  const agentName = AGENT_NAMES[convAgent ?? currentAgent()];
  const card = make("div", "perm");
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", `${agentName} pede permissão`);
  card.tabIndex = -1;
  const head = make("div", "perm-head");
  head.append(icon(toolIcon(ev.tool)));
  const what = make("span", "perm-what");
  what.append(`${agentName} quer `, make("b", "", ev.title));
  head.append(what, make("span", "perm-status"));
  card.append(head);
  if (ev.detail) card.append(make("pre", "perm-cmd", ev.detail));
  if (ev.diff) card.append(diffView(ev.diff));

  const allow = ev.options.find((o) => o.kind === "allow_once") ?? ev.options.find((o) => o.kind.startsWith("allow"));
  const deny = ev.options.find((o) => o.kind === "reject_once") ?? ev.options.find((o) => o.kind.startsWith("reject"));
  const entry = { id: ev.id, card, allow, deny, ev };
  const actions = make("div", "perm-actions");
  for (const o of ev.options) {
    const isAllow = o.kind.startsWith("allow");
    const b = make("button", `btn sm${o === allow ? " primary" : ""}${isAllow ? "" : " deny"}`, OPTION_LABEL[o.kind] ?? o.name);
    b.type = "button";
    if (o.name && OPTION_LABEL[o.kind] !== o.name) b.dataset.tip = o.name;
    if (o === allow) b.append(make("kbd", "", "Enter"));
    else if (o === deny) b.append(make("kbd", "", "Esc"));
    b.addEventListener("click", () => answer(entry, o, isAllow ? `Permitido: ${ev.title}` : `Negado: ${ev.title}`, isAllow));
    actions.append(b);
  }
  card.append(actions);
  pending.push(entry);
  insertBlock(card);
  // Take the keyboard unless the user is in the middle of typing.
  if (!(document.activeElement === draft && draft.value)) card.focus({ preventScroll: true });
  thread.scrollTop = thread.scrollHeight;
}

// The turn ended (or was stopped) with questions open: the agent is not waiting any more.
function expirePermissions() {
  for (const entry of [...pending]) settle(entry, "Sem resposta", null);
}

// Enter allows and Esc denies the oldest open question, but only when that cannot be mistaken
// for typing: the card has focus, or nothing does, or the message box is empty.
document.addEventListener("keydown", (e) => {
  const entry = pending[0];
  if (!entry || (e.key !== "Enter" && e.key !== "Escape") || e.isComposing) return;
  if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  const t = document.activeElement;
  // Enter on a focused button is that button's own click, whichever it is.
  if (e.key === "Enter" && t instanceof HTMLButtonElement) return;
  if (!(t === document.body || entry.card.contains(t) || (t === draft && !draft.value))) return;
  if (menuOpen() || projectOpen()) return;
  e.preventDefault();
  e.stopPropagation();
  const title = entry.card.querySelector(".perm-what b").textContent;
  if (e.key === "Enter") {
    if (entry.allow) answer(entry, entry.allow, `Permitido: ${title}`, true);
  } else {
    answer(entry, entry.deny, `Negado: ${title}`, false);
  }
}, true);

// Called by app.js for the events only Código mode produces.
function codeEvent(ev) {
  if (ev.kind === "setup") setupEvent(ev);
  else if (ev.kind === "tool") {
    toolEvent(ev);
    if (ev.status === "done" || ev.status === "failed") dockRefresh();
  }
  else if (ev.kind === "permission") permissionEvent(ev);
}

// ---------- Start
document.fonts.ready.then(() => {
  setMode("chat");
  requestAnimationFrame(() => modeSeg.classList.add("ready"));
});
// Same as the agent switch: the spring must not chase a window being resized.
addEventListener("resize", () => {
  modeSeg.classList.remove("ready");
  placeModeThumb();
  requestAnimationFrame(() => requestAnimationFrame(() => modeSeg.classList.add("ready")));
});
