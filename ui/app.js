// Facet UI behavior. The agents run in Rust (src/chat.rs); this file only renders the chat.
"use strict";

const $ = (sel) => document.querySelector(sel);
const app = $("#app");
const root = document.documentElement;

// localStorage only holds view preferences; it can be unavailable, so never depend on it.
const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* preference just won't persist */ }
  },
};

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  hideTip();
  const tbOpen = tbMenu.hasAttribute("data-open");
  if (tbOpen) {
    setTbMenu(false);
    tbMore.focus();
  }
  if (menuRow) setConvMenu(false);
  if (menuOpen()) {
    setModelMenu(false);
    modelChip.focus();
  }
  // Esc stops a streaming reply, but only when it has nothing else to close first.
  // An open <dialog> (the image viewer) closes itself on Esc; the reply keeps going.
  const dialog = document.querySelector("dialog[open]");
  if (!tbOpen && !menuRow && !menuOpen() && !dialog && busy && !main.classList.contains("settings") && searchBox.hidden) stopReply();
});

// ---------- Sidebar
// `auto`: collapsed because the window is narrow, which is not the user's choice and is not remembered.
function setCollapsed(collapsed, auto = false) {
  app.classList.toggle("collapsed", collapsed);
  // Hidden sidebar must not keep keyboard focus targets.
  $("#sidebar").inert = collapsed;
  if (!auto) store.set("facet.sidebar", collapsed ? "closed" : "open");
  const toggle = $("#sidebar-toggle");
  const label = collapsed ? t.app.openSidebar : t.app.collapseSidebar;
  toggle.setAttribute("aria-label", label);
  toggle.dataset.tip = label;
}
$("#sidebar-toggle").addEventListener("click", () => setCollapsed(!app.classList.contains("collapsed")));

// ---------- Sidebar width: drag the right edge (or arrow keys on the handle), remembered.
const SB_MIN = 200, SB_MAX = 420;
function setSidebarWidth(px) {
  const w = Math.round(Math.min(SB_MAX, Math.max(SB_MIN, px)));
  app.style.setProperty("--sb-w", `${w}px`);
  return w;
}
{
  const saved = Number(store.get("facet.sidebarWidth"));
  if (saved) setSidebarWidth(saved);
  const handle = $("#sb-resize");
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    app.classList.add("resizing");
    const left = app.getBoundingClientRect().left;
    let raf = 0, x = e.clientX;
    const move = (ev) => {
      x = ev.clientX;
      // One write per frame: each width change reflows the thread.
      raf ||= requestAnimationFrame(() => { raf = 0; setSidebarWidth(x - left); });
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      app.classList.remove("resizing");
      store.set("facet.sidebarWidth", String(setSidebarWidth(x - left)));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  });
  // Double-click restores the default width.
  handle.addEventListener("dblclick", () => { app.style.removeProperty("--sb-w"); store.set("facet.sidebarWidth", ""); });
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 40 : 16;
    const cur = $("#sidebar").offsetWidth;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      store.set("facet.sidebarWidth", String(setSidebarWidth(cur + (e.key === "ArrowRight" ? step : -step))));
    }
  });
}

// ---------- Window controls (native frame is off; see tauri.conf.json)
const appWindow = window.__TAURI__.window.getCurrentWindow();
const maxBtn = $("#win-max");
async function syncMaximized() {
  const maxed = await appWindow.isMaximized();
  maxBtn.classList.toggle("maximized", maxed);
  maxBtn.setAttribute("aria-label", maxed ? t.app.restore : t.app.maximize);
}
$("#win-min").addEventListener("click", () => appWindow.minimize());
maxBtn.addEventListener("click", () => appWindow.toggleMaximize());
$("#win-close").addEventListener("click", () => appWindow.close());
appWindow.onResized(syncMaximized);
syncMaximized();
// F11, like a browser: the native frame is off, so nothing else offers it.
document.addEventListener("keydown", async (e) => {
  if (e.key !== "F11" || e.repeat) return;
  e.preventDefault();
  appWindow.setFullscreen(!(await appWindow.isFullscreen()));
});

// Ctrl + / Ctrl - / Ctrl 0, like a browser, remembered across launches. The whole webview
// zooms, split panes included. No animation: it is a keyboard action.
const ZOOMS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
const webview = window.__TAURI__.webview?.getCurrentWebview?.();
function setZoom(z) {
  store.set("facet.zoom", String(z));
  webview?.setZoom(z).catch(() => {});
}
const savedZoom = Number(store.get("facet.zoom"));
if (!window.facetPane && ZOOMS.includes(savedZoom) && savedZoom !== 1) setZoom(savedZoom);
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const cur = Number(store.get("facet.zoom")) || 1;
  const i = ZOOMS.indexOf(ZOOMS.includes(cur) ? cur : 1);
  let next;
  if (e.key === "=" || e.key === "+") next = ZOOMS[Math.min(i + 1, ZOOMS.length - 1)];
  else if (e.key === "-" || e.key === "_") next = ZOOMS[Math.max(i - 1, 0)];
  else if (e.key === "0") next = 1;
  else return;
  e.preventDefault();
  setZoom(next);
});

// ---------- Composer
const composer = $("#composer");
const draft = $("#draft");

function autosize() {
  draft.style.height = "auto";
  draft.style.height = `${Math.min(draft.scrollHeight, 200)}px`;
  composer.classList.toggle("has-text", draft.value.trim() !== "");
  updateSend();
}
draft.addEventListener("input", autosize);
draft.addEventListener("input", mascot.activity);
mascot.mount(composer);

// The rim's light follows the pointer, like prism's rim canvas, but in CSS: only a custom
// property changes, so nothing repaints while the pointer is elsewhere.
let rimFrame = 0;
composer.addEventListener("pointermove", (e) => {
  mascot.activity();
  if (rimFrame) return;
  // Pointer events can outrun frames; apply only the latest position once per frame.
  const { clientX, clientY } = e;
  rimFrame = requestAnimationFrame(() => {
    rimFrame = 0;
    const r = composer.getBoundingClientRect();
    composer.style.setProperty("--rim-x", `${clientX - r.left}px`);
    composer.style.setProperty("--rim-y", `${clientY - r.top}px`);
  });
});
composer.addEventListener("pointerleave", () => {
  cancelAnimationFrame(rimFrame);
  rimFrame = 0;
  composer.style.removeProperty("--rim-x");
  composer.style.removeProperty("--rim-y");
});

// The whole card is the input target, not just the text lines.
composer.addEventListener("mousedown", (e) => {
  if (e.target.closest("button, .mascot, .menu")) return;
  if (e.target !== draft) {
    e.preventDefault();
    draft.focus();
  }
});


// ---------- Agent switch
const seg = $("#agents");
const thumb = seg.querySelector(".seg-thumb");
const AGENT_NAMES = { claude: "Claude", codex: "Codex", gemini: "Gemini", grok: "Grok", cursor: "Cursor", opencode: "OpenCode" };

function placeThumb() {
  const active = seg.querySelector('[aria-checked="true"]');
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.translate = `${active.offsetLeft}px 0`;
}

// Settings > Interface > Pet and theme. Unset, the pet and the colors follow the agent; set,
// they stay on that pet whatever agent the chat uses.
const pinnedPet = () => {
  const p = store.get("facet.pet");
  return Object.hasOwn(AGENT_NAMES, p) ? p : null;
};
function applyLook(agent) {
  const look = pinnedPet() || agent;
  root.dataset.agent = look;
  mascot.setAgent(look);
}

function setAgent(name) {
  for (const b of seg.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(b.dataset.agent === name));
    b.tabIndex = b.dataset.agent === name ? 0 : -1; // roving: arrows move inside the group
  }
  draft.placeholder = name === "claude" ? t.app.askAnything : t.app.askAgent({ agent: AGENT_NAMES[name] });
  applyLook(name);
  placeThumb();
  store.set("facet.agent", name);
  renderModel();
  fetchOffer(name);
  renderUsage();
  refreshUsage(name);
  document.dispatchEvent(new Event("facet:agent")); // agents.js: the setup card follows the agent
}

seg.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b && !chatting()) setAgent(b.dataset.agent);
});

// Radio-group keys: arrows move and select, wrapping around.
seg.addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step || chatting()) return;
  e.preventDefault();
  const radios = [...seg.querySelectorAll("button")];
  const next = radios[(radios.indexOf(document.activeElement) + step + radios.length) % radios.length];
  setAgent(next.dataset.agent);
  next.focus();
});

const currentAgent = () => seg.querySelector('[aria-checked="true"]').dataset.agent;

const petSelect = $("#pet");
petSelect.value = pinnedPet() || "";
petSelect.addEventListener("change", () => {
  store.set("facet.pet", petSelect.value);
  applyLook(currentAgent());
});
// Split panes are separate documents: they hear the change through storage events.
addEventListener("storage", (e) => {
  if (e.key !== "facet.pet") return;
  petSelect.value = pinnedPet() || "";
  petSelect.dispatchEvent(new Event("change")); // also refreshes select.js's label
});

// Opens a popover above or below its control, wherever there is more room, and never taller than
// that room: a long list scrolls inside the menu instead of running off the window. `wrap` is the
// menu's positioned parent; `trigger` (optional) is where it grows from.
function placeMenu(menu, wrap, trigger, cap = 360) {
  const r = wrap.getBoundingClientRect();
  const above = r.top - 14;
  const below = innerHeight - r.bottom - 14;
  const up = menu.scrollHeight + 2 <= above || above >= below;
  menu.classList.toggle("down", !up);
  menu.style.maxHeight = `${Math.max(96, Math.min(cap, (up ? above : below) - 10))}px`;
  // Sideways too: a menu anchored to a control near the window's edge is nudged back inside.
  const left = r.left + menu.offsetLeft;
  const dx = Math.max(8 - left, Math.min(0, innerWidth - 8 - (left + menu.offsetWidth)));
  menu.style.translate = dx ? `${dx}px 0` : "";
  if (trigger) menu.style.transformOrigin = `${trigger.offsetLeft + trigger.offsetWidth / 2 - menu.offsetLeft - dx}px ${up ? 100 : 0}%`;
}

// ---------- Model and effort picker
// Claude's choices are the `--model` aliases and `--effort` levels of Claude Code. The other
// agents list their own over ACP once a session exists; the last list is cached so the chip
// works before the first message of a later run. `name` is what the agent says it is really
// running; `real` is its current effort.
const models = {
  claude: {
    name: null,
    options: [
      { value: "", name: t.common.default },
      { value: "fable", name: "Fable" },
      { value: "opus", name: "Opus" },
      { value: "sonnet", name: "Sonnet" },
      { value: "haiku", name: "Haiku" },
    ],
  },
  codex: { name: null, options: [] },
  gemini: { name: null, options: [] },
  grok: { name: null, options: [] },
  cursor: { name: null, options: [] },
  opencode: { name: null, options: [] },
};
const EFFORT_NAMES = { low: t.effort.low, medium: t.effort.medium, high: t.effort.high, xhigh: t.effort.xhigh, max: "Ultracode" };
const efforts = {
  claude: {
    real: null,
    options: [{ value: "", name: t.common.default }, ...Object.entries(EFFORT_NAMES).map(([value, name]) => ({ value, name }))],
  },
  codex: { real: null, options: [] },
  gemini: { real: null, options: [] },
  grok: { real: null, options: [] },
  cursor: { real: null, options: [] },
  opencode: { real: null, options: [] },
};
// Claude's lineup with real names ("Fable 5.2"), from the catalog Claude Code keeps locally
// (src/catalog.rs). Aliases stay the values, so "Opus" keeps following the newest Opus; older
// versions go by full id. Without the catalog the menu keeps the bare aliases above.
const CLAUDE_ALIASES = models.claude.options;
function applyClaudeCatalog(c) {
  if (!c) {
    models.claude.options = CLAUDE_ALIASES;
    return;
  }
  const byId = new Map(c.models.map((m) => [m.id, m]));
  const aliasOf = new Map(c.aliases.map(([alias, id]) => [id, alias]));
  const fmt = new Intl.NumberFormat(LOCALE_TAG, { notation: "compact" });
  const sub = (m) => [m.description, m.context && t.app.context({ n: fmt.format(m.context) })].filter(Boolean).join(" · ");
  const def = byId.get(c.default);
  models.claude.options = [
    def
      ? { value: "", name: t.app.defaultIs({ name: def.name }), chip: def.name, sub: t.app.defaultSub, tip: def.id }
      : { value: "", name: t.common.default },
    ...c.models.filter((m) => m.main).map((m) => ({ value: aliasOf.get(m.id) ?? m.id, name: m.name, sub: sub(m), tip: m.id })),
    ...c.models.filter((m) => !m.main).map((m) => ({ value: m.id, name: m.name, older: true, tip: m.id })),
  ];
}
async function loadClaudeCatalog() {
  try {
    applyClaudeCatalog(await invoke("claude_catalog", { account: pickedAccount("claude") }));
  } catch {
    applyClaudeCatalog(null);
  }
  if (currentAgent() === "claude") renderModel();
}

const readCache = (key) => {
  try { return JSON.parse(store.get(key) ?? "[]"); } catch { return []; }
};
for (const a of ["codex", "gemini", "grok", "cursor", "opencode"]) {
  models[a].options = readCache(`facet.modelopts.${a}`);
  efforts[a].options = readCache(`facet.effortopts.${a}`);
}
// An ACP agent's model and effort lists used to arrive only with the first reply, so a new
// user could not pick either before sending. src/acp.rs `offer` reads them from a session
// opened without a prompt. Once per launch, and only for an agent whose lists were never
// seen: a logged-out agent fails quietly and is asked again on the next launch.
const offered = new Set();
async function fetchOffer(agent) {
  if (agent === "claude" || offered.has(agent)) return;
  // Cursor used to bake effort into the model id. That cache has no effort list.
  const stale = agent === "cursor" && readCache("facet.modelopts.cursor").some((o) => String(o?.value).includes("["));
  if (!stale && store.get(`facet.modelopts.${agent}`) !== null && store.get(`facet.effortopts.${agent}`) !== null) return;
  offered.add(agent);
  let o;
  try {
    o = await invoke("agent_offer", { agent, account: pickedAccount(agent) });
  } catch {
    return;
  }
  // Saved even when empty: an agent without levels is not asked again.
  store.set(`facet.modelopts.${agent}`, JSON.stringify(o.models));
  store.set(`facet.effortopts.${agent}`, JSON.stringify(o.efforts));
  models[agent].options = o.models;
  efforts[agent].options = o.efforts;
  if (agent === "cursor") {
    const picked = pickedModel(agent);
    const bare = picked.split("[")[0];
    if (bare && bare !== picked && o.models.some((m) => m.value === bare)) store.set("facet.model.cursor", bare);
  }
  // What a new session runs, until a reply says otherwise.
  efforts[agent].real ??= o.effort;
  if (agent === currentAgent()) renderModel();
}
// Accounts (src/accounts.rs): extra logins of an agent, each its own CLI home. The pick is per
// agent and per conversation: a conversation keeps the account it started with, and a new one
// starts on the active account unless the menu says otherwise.
const accountList = {}; // agent -> [{ id, label, principal, active }]
const accountPick = {}; // agent -> id chosen in the menu (absent = the active one)
const accountsOf = (agent) => accountList[agent] ?? [];
// Until Rust answers with the list, the last active account seen is the answer: falling back
// to "main" made every launch read and show the principal account's usage.
const pickedAccount = (agent) => accountPick[agent] ?? accountsOf(agent).find((a) => a.active)?.id
  ?? store.get(`facet.account.${agent}`) ?? "main";
async function loadAccounts() {
  for (const agent of Object.keys(models)) {
    try {
      const before = pickedAccount(agent);
      // The main account's label comes from Rust in English; the UI names it in its own language.
      accountList[agent] = (await invoke("accounts_list", { agent })).map((a) => (a.principal ? { ...a, label: t.accounts.main } : a));
      const active = accountList[agent].find((a) => a.active)?.id;
      if (active) store.set(`facet.account.${agent}`, active);
      // A read made for another account before the list arrived is not this one's.
      if (pickedAccount(agent) !== before) {
        delete usage[agent];
        lastFetch[agent] = 0;
        if (agent === currentAgent()) refreshUsage(agent);
      }
    } catch { /* none yet */ }
  }
  renderModel();
  renderUsage();
  document.dispatchEvent(new Event("facet:accounts"));
  loadClaudeCatalog(); // after the accounts: the catalog is per account
}

const modelChip = $("#model-chip");
const modelMenu = $("#model-menu");

const pickedModel = (agent) => store.get(`facet.model.${agent}`) ?? "";
const pickedEffort = (agent) => store.get(`facet.effort.${agent}`) ?? "";
const effortName = (o) => EFFORT_NAMES[o.value] ?? o.name;

function renderModel() {
  const agent = currentAgent();
  const m = models[agent];
  const picked = pickedModel(agent);
  const option = m.options.find((o) => o.value === picked);
  const label = m.name ?? option?.chip ?? option?.name ?? t.common.defaultModel;
  $("#model-name").textContent = label;
  modelChip.dataset.label = label;
  modelChip.querySelector("use").setAttribute("href", `#g-${agent}`);
  // Effort has its own pill (effort.js); this menu lists models, and accounts when there are several.
  if (typeof renderEffort === "function") renderEffort();
  const empty = m.options.length === 0 && accountsOf(agent).length <= 1;
  modelChip.setAttribute("aria-disabled", String(empty));
  if (empty) modelChip.dataset.tip = t.app.modelsAfterFirst({ agent: AGENT_NAMES[agent] });
  else modelChip.dataset.tip = label; // a long name is cut on a narrow composer
  // Rebuilding items while the menu fades out would visibly change them mid-exit: only the
  // pressed mark updates in place, and a new list waits for the close transition.
  const sig = agent + JSON.stringify([m.options, accountsOf(agent)]);
  if (sig !== menuSig) {
    menuSig = sig;
    if (getComputedStyle(modelMenu).visibility === "visible") menuStale = true;
    else buildMenuItems();
  }
  markPressed();
}

function markPressed() {
  const agent = currentAgent();
  const picked = { model: pickedModel(agent), account: pickedAccount(agent) };
  for (const item of modelMenu.querySelectorAll(".menu-item")) {
    item.setAttribute("aria-pressed", String(item.dataset.value === picked[item.dataset.kind]));
  }
}

let menuSig = "";
let menuStale = false;
function buildMenuItems() {
  menuStale = false;
  const agent = currentAgent();
  const section = (kind, label, options) => {
    if (!options.length) return [];
    const head = document.createElement("div");
    head.className = "menu-label";
    head.textContent = label;
    return [head, ...options.map((o) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "menu-item";
      item.dataset.kind = kind;
      item.dataset.value = o.value;
      // One line, cut with an ellipsis: ACP model names can be long ("Claude Sonnet 4.6 (Thinking)").
      const label = make("span", "mi-label", o.name);
      if (o.sub) {
        const text = make("span", "mi-text");
        text.append(label, make("span", "mi-sub", o.sub));
        item.append(text);
        item.classList.add("two-line");
      } else item.append(label);
      if (o.tip) item.dataset.tip = o.tip;
      else label.title = o.name;
      item.insertAdjacentHTML("beforeend", '<svg class="tick"><use href="#i-check"/></svg>');
      return item;
    })];
  };
  modelMenu.replaceChildren(
    ...section("model", t.app.model, models[agent].options.filter((o) => !o.older)),
    ...section("model", t.app.olderVersions, models[agent].options.filter((o) => o.older)),
    // Only worth a section when there is a choice.
    ...section("account", t.app.account, accountsOf(agent).length > 1 ? accountsOf(agent).map((a) => ({ value: a.id, name: a.label })) : []),
  );
  if (accountsOf(agent).length > 1) {
    const all = make("button", "menu-item all-panes", t.app.accountEverywhere);
    all.type = "button";
    all.dataset.kind = "all";
    all.dataset.value = ""; // never matches a pick, so markPressed leaves it unpressed
    all.dataset.tip = t.app.accountEverywhereTip;
    modelMenu.append(all);
  }
  markPressed();
}
modelMenu.addEventListener("transitionend", (e) => {
  if (e.target === modelMenu && e.propertyName === "visibility" && menuStale && !menuOpen()) buildMenuItems();
});

const menuOpen = () => modelMenu.hasAttribute("data-open");

// Claude's prompt cache belongs to one model: after a switch the next message sends the whole
// context again at the cache-write price (twice fresh input). Said when the pick is made, so it
// can be undone. Only with a context this run of the app saw, still cached and worth the line.
function warnModelSwitch(agent, pick) {
  const ctx = openId && ctxById.get(openId);
  if (agent !== "claude" || !ctx?.at || !pick || pick === models[agent].value) return;
  if (Date.now() - ctx.at > 60 * 60 * 1000 || ctx.used < 20000) return;
  addNotice(t.app.modelSwitchCost({ k: Math.round(ctx.used / 1000) }));
}

function setModelMenu(open) {
  if (open) {
    if (menuStale) buildMenuItems();
    // Grow from the chip, not from a fixed corner. offset* ignore the menu's closed scale (.96),
    // which would skew getBoundingClientRect; both share .model-wrap as offsetParent.
    placeMenu(modelMenu, modelChip.parentElement, modelChip);
  }
  modelMenu.toggleAttribute("data-open", open);
  modelChip.setAttribute("aria-expanded", String(open));
}

modelChip.addEventListener("click", (e) => {
  e.stopPropagation();
  if (modelChip.getAttribute("aria-disabled") !== "true") setModelMenu(!menuOpen());
});
modelMenu.addEventListener("click", (e) => {
  const item = e.target.closest(".menu-item");
  if (!item) return;
  const agent = currentAgent();
  if (item.dataset.kind === "account") return pickAccount(agent, item.dataset.value);
  if (item.dataset.kind === "all") {
    setModelMenu(false);
    return pickAccountEverywhere(agent, pickedAccount(agent));
  }
  if (item.dataset.kind === "model") warnModelSwitch(agent, item.dataset.value);
  store.set(`facet.${item.dataset.kind}.${agent}`, item.dataset.value);
  // Until the agent confirms on the next message, show the pick, not the old one.
  models[agent].name = null;
  setModelMenu(false);
  renderModel();
});
document.addEventListener("click", (e) => {
  if (menuOpen() && !modelMenu.contains(e.target)) setModelMenu(false);
});

// The vial and the status describe one account: drop what was read for the other. In a
// conversation already under way the next send moves it (Rust catches the new session up).
function pickAccount(agent, id) {
  accountPick[agent] = id;
  store.set(`facet.account.${agent}`, id);
  invoke("account_use", { agent, id }).catch(() => {}); // also the default for new conversations
  delete usage[agent];
  lastFetch[agent] = 0;
  setModelMenu(false);
  renderModel();
  renderUsage();
  refreshUsage(agent);
  refreshStatus(true);
  if (agent === "claude") loadClaudeCatalog();
}

// Split view: every pane runs its own app.js with its own pick, so the others hear it here. A
// pane's conversation moves to the account on its next message, as with a pick of its own.
const accountBus = new BroadcastChannel("facet.account");
accountBus.addEventListener("message", ({ data }) => pickAccount(data.agent, data.id));
function pickAccountEverywhere(agent, id) {
  pickAccount(agent, id);
  accountBus.postMessage({ agent, id });
  const name = accountsOf(agent).find((a) => a.id === id)?.label ?? id;
  toast(t.app.accountEverywhereDone({ name }));
}

// ---------- Plan usage (only what the agent reports; "—" until then)
const usage = {};
const usageEl = $("#usage");
// "at 14:30" within a day, "in 3 days" beyond it.
function fmtReset(secs) {
  const ms = secs * 1000 - Date.now();
  if (ms <= 0) return t.app.resetNow;
  if (ms < 864e5) return t.app.resetAt({ time: new Date(secs * 1000).toLocaleTimeString(LOCALE_TAG, { hour: "2-digit", minute: "2-digit" }) });
  const days = Math.round(ms / 864e5);
  return (days === 1 ? t.app.resetInDay : t.app.resetInDays)({ n: days });
}

// "Nov 29, 4:20pm" (as `claude /usage` prints it) to unix seconds, or undefined for any other text.
function parseResetText(t) {
  const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(t ?? "");
  if (!m) return undefined;
  const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[1].toLowerCase());
  if (month < 0) return undefined;
  let hour = Number(m[3]) % 12;
  if (m[5].toLowerCase() === "pm") hour += 12;
  const now = new Date();
  let d = new Date(now.getFullYear(), month, Number(m[2]), hour, Number(m[4] ?? 0));
  if (d.getTime() < now.getTime() - 36e5 * 36) d = new Date(now.getFullYear() + 1, month, Number(m[2]), hour, Number(m[4] ?? 0));
  return Math.floor(d.getTime() / 1000);
}

const normWindows = (ws) => (ws ?? []).map((w) => ({ ...w, resetsAt: w.resetsAt ?? parseResetText(w.resetsText) }));

// Last result per agent, so the vial has a value right at startup. A window past its reset
// describes a period that is over, so it is never shown; one with no known reset expires after 6h.
const usageAt = {}; // agent -> ms of the last successful read
function loadCachedUsage(agent) {
  // The cache holds the principal account's reading only (see setUsage).
  if (pickedAccount(agent) !== "main") return;
  try {
    const c = JSON.parse(store.get(`facet.usage.${agent}`) ?? "null");
    if (!c) return;
    const now = Date.now();
    const live = c.windows.filter((w) => (w.resetsAt ? w.resetsAt * 1000 > now : now - c.at < 6 * 36e5));
    if (live.length) {
      usage[agent] = live;
      usageAt[agent] = c.at;
    }
  } catch { /* no cache */ }
}
function setUsage(agent, windows) {
  usage[agent] = windows;
  usageAt[agent] = Date.now();
  // The cache is the principal account's; another account's reading is never stored there.
  if (pickedAccount(agent) === "main") store.set(`facet.usage.${agent}`, JSON.stringify({ at: usageAt[agent], windows }));
}

// Read on demand by Rust from the CLI itself (no model tokens; see src/usage.rs). At most once
// per 2 minutes per agent. Claude also gets live windows from its stream (usage event).
const lastFetch = {};
async function refreshUsage(agent) {
  if (Date.now() - (lastFetch[agent] ?? 0) < 12e4) return;
  lastFetch[agent] = Date.now();
  try {
    const found = await window.__TAURI__.core.invoke("plan_usage", { agent, account: pickedAccount(agent) });
    if (found?.windows?.length) setUsage(agent, normWindows(found.windows));
    if (found?.spend) spend[agent] = found.spend;
    if (found?.notes) usageNotes[agent] = found.notes;
  } catch { /* keep what we had */ }
  if (agent === currentAgent()) renderUsage();
  document.dispatchEvent(new Event("facet:usage"));
}
for (const a of Object.keys(AGENT_NAMES)) loadCachedUsage(a);

// ---------- Usage popover: click the ring for each window with its bar and reset, and (Claude)
// what /usage says weighs on it. Read with the same zero-token command as the ring.
const usageNotes = {};
// Plain DOM: `make` is defined further down this file and is not ready at load time.
const usagePop = document.createElement("div");
usagePop.className = "menu glass usage-pop";
usagePop.setAttribute("role", "dialog");
usagePop.setAttribute("aria-label", t.app.usageTitle);
composer.append(usagePop);
const WINDOW_LABEL = { "5h": () => t.app.windowSession, "7d": () => t.app.windowWeek };
function renderUsagePop() {
  const agent = currentAgent();
  const windows = usage[agent] ?? [];
  const rows = [make("div", "menu-label", t.app.usageOf({ agent: AGENT_NAMES[agent] }))];
  for (const w of windows) {
    const row = make("div", "upop-row");
    const pct = Math.round(w.used * 100);
    const bar = make("div", "upop-bar");
    const fill = make("i", "");
    fill.style.width = `${Math.min(100, pct)}%`;
    bar.append(fill);
    row.classList.toggle("high", w.used >= 0.9);
    row.append(
      make("span", "upop-name", WINDOW_LABEL[w.name]?.() ?? w.name),
      make("span", "upop-pct", t.app.pctUsed({ pct })),
      bar,
      make("span", "upop-reset", t.app.resetsWhen({ when: w.resetsAt ? fmtReset(w.resetsAt) : (w.resetsText ?? "—") })),
    );
    rows.push(row);
  }
  if (!windows.length) rows.push(make("p", "upop-empty", spend[agent] ? fmtSpend(spend[agent]) : (NO_USAGE[agent] ?? t.app.planNoData)));
  if (usageNotes[agent]) {
    const more = document.createElement("details");
    more.className = "upop-notes";
    more.append(make("summary", "", t.app.usageWhy), make("pre", "", usageNotes[agent]));
    rows.push(more);
  }
  if (agent === "claude") rows.push(make("p", "upop-foot", t.app.usagePasses));
  usagePop.replaceChildren(...rows);
}
function setUsagePop(open) {
  if (open) {
    renderUsagePop();
    placeMenu(usagePop, composer, usageEl, 420);
    // Fresh numbers when the popover opens, still within the ring's 2-minute throttle.
    const agent = currentAgent();
    if (Date.now() - (lastFetch[agent] ?? 0) > 3e4) {
      lastFetch[agent] = 0;
      refreshUsage(agent).then(() => usagePop.hasAttribute("data-open") && renderUsagePop());
    }
  }
  usagePop.toggleAttribute("data-open", open);
  usageEl.setAttribute("aria-expanded", String(open));
}
usageEl.setAttribute("role", "button");
usageEl.setAttribute("aria-haspopup", "dialog");
usageEl.addEventListener("click", (e) => {
  e.stopPropagation();
  setUsagePop(!usagePop.hasAttribute("data-open"));
});
usageEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); usageEl.click(); }
});
usagePop.addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => usagePop.hasAttribute("data-open") && setUsagePop(false));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && usagePop.hasAttribute("data-open")) { setUsagePop(false); usageEl.focus(); }
});
// Agents with no plan limit report what they spent instead (OpenCode): { tokens, costUsd, days }.
const spend = {};
const fmtSpend = (s) => t.app.spend({
  tokens: new Intl.NumberFormat(LOCALE_TAG, { notation: "compact", maximumFractionDigits: 1 }).format(s.tokens),
  cost: new Intl.NumberFormat(LOCALE_TAG, { style: "currency", currency: "USD" }).format(s.costUsd),
  days: s.days,
});

const NO_USAGE = {
  claude: t.app.usageClaude,
  codex: t.app.usageCodex,
  gemini: t.app.usageGemini,
  grok: t.app.usageGrok,
  cursor: t.app.usageCursor,
  opencode: t.app.usageOpencode,
};
const ago = (ms) => {
  const min = Math.max(0, Math.round((Date.now() - ms) / 6e4));
  return min < 1 ? t.app.updatedNow : min < 60 ? t.app.updatedMin({ n: min }) : t.app.updatedHours({ n: Math.round(min / 60) });
};

function renderUsage() {
  const agent = currentAgent();
  const windows = usage[agent];
  const ring = usageEl.querySelector(".ring-fill");
  if (!windows?.length && spend[agent]) {
    // No limit to fill, so the ring stays empty and the text is the week's spend.
    const s = spend[agent];
    usageEl.querySelector(".usage-text").textContent = t.app.spendShort({
      days: s.days,
      tokens: new Intl.NumberFormat(LOCALE_TAG, { notation: "compact", maximumFractionDigits: 1 }).format(s.tokens),
    });
    ring.style.strokeDashoffset = "100";
    usageEl.className = "usage";
    usageEl.setAttribute("aria-label", fmtSpend(s));
    usageEl.dataset.tip = `${fmtSpend(s)}\n${t.app.usageOpencode}`;
    return;
  }
  if (!windows?.length) {
    usageEl.querySelector(".usage-text").textContent = "—";
    ring.style.strokeDashoffset = "100";
    usageEl.className = "usage";
    usageEl.setAttribute("aria-label", t.app.planUsageNone);
    usageEl.dataset.tip = NO_USAGE[agent] ?? t.app.planNoData;
    return;
  }
  const top = windows.reduce((a, b) => (b.used > a.used ? b : a));
  const pct = (w) => `${Math.round(w.used * 100)}%`;
  usageEl.querySelector(".usage-text").textContent = windows.map((w) => `${w.name} ${pct(w)}`).join(" · ");
  ring.style.strokeDashoffset = String(100 - Math.min(100, top.used * 100));
  usageEl.setAttribute("aria-label", t.app.planUsage({ list: windows.map((w) => `${w.name} ${pct(w)}`).join(", ") }));
  usageEl.className = `usage${top.used >= 0.9 ? " high" : top.used >= 0.7 ? " warn" : ""}`;
  usageEl.dataset.tip = windows
    .map((w) => t.app.windowUsed({ window: w.name, pct: pct(w) }) + (w.resetsAt ? t.app.resets({ when: fmtReset(w.resetsAt) }) : ""))
    .join("\n");
}

// ---------- Chat
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
listen("accounts", loadAccounts);
loadAccounts();
const main = $(".main");
const thread = $("#thread");
const sendBtn = $("#send");
// The view on screen: events of any other are background (see `bg`). Every split pane is its own
// page listening to the same events, so each one counts from its own range.
let conv = (window.facetPane?.index ?? 0) * 1e6 + 1;
let convSeq = conv; // source of fresh `conv` values; a conversation kept running in the background keeps its own
let convAgent = null;
let busy = false;
let stopping = false;
let sending = Promise.resolve();
let reply = null; // the assistant message being streamed: { el, text }
let remoteUrl = null; // the claude.ai link while the open chat has Remote Control on
// Messages typed while the agent is still answering wait here and go out when it ends,
// like Claude Code's queue. Arrow up pulls them back into the draft to edit.
const queue = [];
const queueEl = $("#queue");

// ---------- Attachments: { name, mime, size, data (base64), kind }. They only live until the
// message is sent; the agent gets them as content blocks (see src/attach.rs).
const MB = 1024 * 1024;
const MAX_FILES = 10;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
// A file dragged from the Linux file manager arrives with an empty `type`: the extension decides.
const IMAGE_EXT = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const TEXT_EXT = new Set(["txt", "md", "json", "csv", "tsv", "log", "xml", "yaml", "yml", "toml", "ini", "html", "css",
  "js", "mjs", "ts", "tsx", "jsx", "py", "rs", "go", "java", "c", "h", "cpp", "hpp", "cs", "rb", "php", "sh", "sql", "swift", "kt"]);
const attached = [];
const chipsEl = $("#chips");
const attachErr = $("#attach-error");
const fileInput = $("#file");
// The picker shows only what classify() takes, instead of refusing it after the pick.
fileInput.accept = [...IMAGE_TYPES, ".pdf", "text/*", ...[...TEXT_EXT].map((e) => `.${e}`)].join(",");
let attachErrTimer = 0;

function attachError(msg) {
  attachErr.textContent = msg;
  attachErr.hidden = false;
  clearTimeout(attachErrTimer);
  attachErrTimer = setTimeout(() => (attachErr.hidden = true), 6000);
}

const fmtSize = (n) => (n < 1024 ? `${n} B` : n < MB ? `${Math.round(n / 1024)} KB` : `${(n / MB).toFixed(1)} MB`);

// Returns the kind and size limit for a file, or null when its type is not accepted.
function classify(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  const image = IMAGE_TYPES.includes(file.type) ? file.type : !file.type && Object.hasOwn(IMAGE_EXT, ext) && IMAGE_EXT[ext];
  if (image) return { kind: "image", max: 5 * MB, mime: image };
  if (file.type === "application/pdf" || ext === "pdf") return { kind: "pdf", max: 10 * MB };
  if (file.type.startsWith("text/") || file.type === "application/json" || TEXT_EXT.has(ext)) return { kind: "text", max: MB };
  return null;
}

// `removable` chips (the tray) have the × button; the ones on a sent bubble do not.
// Full-window view of an attached image. A modal <dialog>: the browser handles focus, Esc and
// giving focus back. Only a click outside the image closes it, not one on the image.
function openImage(src, name) {
  const box = document.createElement("dialog");
  box.className = "lightbox";
  box.setAttribute("aria-label", name);
  const img = new Image();
  img.alt = name;
  img.addEventListener("load", () => {
    // A tiny paste would be a dot on screen: draw it larger, with crisp pixels.
    const k = Math.floor(240 / Math.max(img.naturalWidth, img.naturalHeight, 1));
    if (k > 1) {
      img.style.width = `${img.naturalWidth * k}px`;
      img.classList.add("pixelated");
    }
  });
  img.src = src;
  const cap = document.createElement("div");
  cap.className = "lightbox-cap";
  cap.textContent = name;
  const x = document.createElement("button");
  x.type = "button";
  x.className = "icon-btn lightbox-x";
  x.setAttribute("aria-label", t.common.close);
  x.innerHTML = '<svg><use href="#w-close"/></svg>';
  box.append(img, cap, x);
  document.body.append(box);
  box.showModal();
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add("open")));
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    box.classList.remove("open");
    box.classList.add("closing");
    setTimeout(() => box.close(), 140);
  };
  // Esc fires `cancel`: held back for the fade, then closed like the button does.
  box.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  box.addEventListener("close", () => box.remove());
  x.addEventListener("click", close);
  // The dialog fills the window, so a click on it and not on a child is a click on the backdrop.
  box.addEventListener("click", (e) => e.target === box && close());
}

function chipList(files, removable) {
  const list = document.createElement("div");
  list.className = "chips";
  files.forEach((f, i) => {
    const chip = document.createElement("div");
    chip.className = f.kind === "image" && f.data ? "chip" : "chip file";
    if (f.kind === "image" && f.data) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = `data:${f.mime};base64,${f.data}`;
      chip.append(img);
      // Clicking the chip shows the image big, to check it is the right one before sending.
      chip.classList.add("zoomable");
      chip.tabIndex = 0;
      chip.setAttribute("role", "button");
      chip.setAttribute("aria-label", t.app.viewImage({ name: f.name }));
      chip.addEventListener("click", (e) => { if (!e.target.closest(".chip-x")) openImage(img.src, f.name); });
      chip.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === chip) {
          e.preventDefault();
          openImage(img.src, f.name);
        }
      });
    }
    const name = document.createElement("span");
    name.className = "chip-name";
    name.textContent = f.name;
    const size = document.createElement("span");
    size.className = "chip-size";
    size.textContent = fmtSize(f.size);
    chip.append(name, size);
    if (removable) {
      const x = document.createElement("button");
      x.type = "button";
      x.className = "chip-x";
      x.textContent = "×";
      x.setAttribute("aria-label", t.app.removeItem({ name: f.name }));
      x.addEventListener("click", () => {
        attached.splice(i, 1);
        renderChips();
        draft.focus();
      });
      chip.append(x);
    }
    list.append(chip);
  });
  return list;
}

function renderChips() {
  const picked = pickedSkills.map((name, i) => {
    const chip = skillChip(name);
    const x = document.createElement("button");
    x.type = "button";
    x.className = "chip-x";
    x.textContent = "×";
    x.setAttribute("aria-label", t.app.removeItem({ name: `/${name}` }));
    x.addEventListener("click", () => {
      pickedSkills.splice(i, 1);
      renderChips();
      draft.focus();
    });
    chip.append(x);
    return chip;
  });
  chipsEl.replaceChildren(...picked, ...mentionChips(), ...chipList(attached, true).children);
  chipsEl.hidden = attached.length === 0 && picked.length === 0 && mentions.length === 0;
  updateSend();
}

// ---------- Skills on demand (src/skills.rs). Typing "/" at the start of the message lists the
// installed ones; a pick becomes a chip, and only then does its text go to the agent, once per
// conversation. Until used they cost no tokens.
const pickedSkills = [];
const mentions = []; // @files picked from the project (mention.js): { path, size, big }
const skillMenu = $("#skill-menu");
let skillList = [];
let skillShown = [];
let skillActive = 0;

function skillChip(name) {
  const chip = document.createElement("div");
  chip.className = "chip file skill";
  const label = document.createElement("span");
  label.className = "chip-name";
  label.textContent = `/${name}`;
  chip.append(label);
  return chip;
}

const skillOpen = () => skillMenu.hasAttribute("data-open");
function setSkillMenu(open) {
  if (open) placeMenu(skillMenu, composer, null, 280);
  skillMenu.toggleAttribute("data-open", open);
  draft.setAttribute("aria-expanded", String(open));
}

function renderSkillMenu() {
  skillMenu.replaceChildren(...skillShown.flatMap((sk, i) => {
    const label = i === 0 ? [make("div", "menu-label", "Skills")] : [];
    const item = document.createElement("button");
    item.type = "button";
    item.className = "menu-item skill-item";
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(i === skillActive));
    item.dataset.i = String(i);
    const name = document.createElement("span");
    name.className = "skill-name";
    name.textContent = `/${sk.name}`;
    const desc = document.createElement("span");
    desc.className = "skill-desc";
    desc.textContent = sk.description;
    item.append(name, desc);
    if (sk.usesFiles) {
      const hint = document.createElement("span");
      hint.className = "skill-hint";
      hint.textContent = t.app.usesFiles;
      item.append(hint);
    }
    return [...label, item];
  }));
  skillMenu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}

let skillsLoaded = false;
async function loadSkills() {
  if (skillsLoaded) return;
  skillsLoaded = true;
  try { skillList = await invoke("skills_list"); } catch { skillList = []; }
  setTimeout(() => (skillsLoaded = false), 5000); // new installs show up without a restart
}
// Loaded ahead so send() can spot named skills without waiting on disk.
loadSkills();
draft.addEventListener("focus", loadSkills);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Skills the message names, no menu needed: "/name" anywhere. Only with the slash: a bare word
// ("review", "loop", "goal") matched skill names in normal sentences and pasted their whole
// text (up to ~9k tokens) into the conversation for good. Not inside a path ("src/caveman.rs").
function namedSkills(text) {
  return skillList.filter((sk) => sk.name.length >= 3 && new RegExp(
    `(?:^|[\\s"'(\\[{,;!?])/${escapeRe(sk.name)}(?=$|[\\s"')\\]},;:!?]|\\.(?!\\w))`, "i",
  ).test(text)).map((sk) => sk.name);
}

async function updateSkillMenu() {
  const m = /^\/(\S*)$/.exec(draft.value);
  if (!m) return setSkillMenu(false);
  await loadSkills();
  const q = m[1].toLowerCase();
  const rank = (a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q));
  const match = (sk) => sk.name.toLowerCase().includes(q) || sk.description.toLowerCase().includes(q);
  skillShown = skillList.filter(match).sort(rank);
  skillActive = 0;
  if (!/^\/(\S*)$/.test(draft.value) || !skillShown.length) return setSkillMenu(false);
  renderSkillMenu();
  setSkillMenu(true);
}

// Like Claude Code: the pick completes the text ("/name "), no chip. send() loads it from the
// text (namedSkills), so the user keeps typing the message right after it.
function pickSkill(sk) {
  draft.value = `/${sk.name} `;
  draft.setSelectionRange(draft.value.length, draft.value.length);
  autosize();
  setSkillMenu(false);
  draft.focus();
}

draft.addEventListener("input", updateSkillMenu);
// Capture phase: runs before the Enter-sends handler below.
draft.addEventListener("keydown", (e) => {
  if (!skillOpen()) return;
  const move = (d) => {
    skillActive = (skillActive + d + skillShown.length) % skillShown.length;
    renderSkillMenu();
  };
  if (e.key === "ArrowDown") move(1);
  else if (e.key === "ArrowUp") move(-1);
  else if ((e.key === "Enter" || e.key === "Tab") && !e.isComposing) pickSkill(skillShown[skillActive]);
  else if (e.key === "Escape") setSkillMenu(false);
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
  e.stopPropagation();
}, true);
skillMenu.addEventListener("mousedown", (e) => e.preventDefault()); // the draft keeps focus
skillMenu.addEventListener("click", (e) => {
  const item = e.target.closest(".skill-item");
  if (item) pickSkill(skillShown[Number(item.dataset.i)]);
});
draft.addEventListener("blur", () => setSkillMenu(false));

const readBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

async function addFiles(files) {
  const errors = [];
  for (const file of files) {
    const c = classify(file);
    if (attached.length >= MAX_FILES) errors.push(t.app.maxFiles({ n: MAX_FILES }));
    else if (!c) errors.push(t.app.badType({ name: file.name }));
    else if (file.size > c.max) errors.push(t.app.tooBig({ name: file.name, mb: c.max / MB }));
    else {
      try {
        const mime = c.kind === "text" ? file.type || "text/plain" : c.kind === "pdf" ? "application/pdf" : c.mime;
        attached.push({ name: file.name || t.app.pasted, mime, size: file.size, data: await readBase64(file), kind: c.kind });
      } catch {
        errors.push(t.app.readFailed({ name: file.name }));
      }
    }
  }
  renderChips();
  if (errors.length) attachError([...new Set(errors)].join(" "));
}
let renderQueued = false;

const chatting = () => main.classList.contains("chatting");

// Agent output is untrusted. Markdown becomes HTML only through DOMPurify, and without
// forms, inputs, ids or classes: nothing that could submit, navigate, or pass for app UI.
const PURIFY = {
  FORBID_TAGS: ["form", "input", "button", "textarea", "select", "style", "img"],
  FORBID_ATTR: ["style", "id"],
};
// The one class that survives is `language-xxx` on <code>: it only names the highlighter.
DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
  if (data.attrName === "class" && !(node.nodeName === "CODE" && /^language-[\w+#.-]+$/.test(data.attrValue))) data.keepAttr = false;
});
const render = (md) => DOMPurify.sanitize(marked.parse(md, { breaks: true }), PURIFY);

// Highlighting runs on the already sanitized tree, and on identical input gives identical
// output, so the block diff in patch() still sees unchanged blocks as equal.
const hlCache = new Map();
function highlight(code) {
  const lang = /(?:^|\s)language-([\w+#.-]+)/.exec(code.className)?.[1]?.toLowerCase();
  if (!lang || !hljs.getLanguage(lang)) return;
  const src = code.textContent;
  const key = `${lang}\0${src}`;
  let html = hlCache.get(key);
  if (html === undefined) {
    try { html = hljs.highlight(src, { language: lang, ignoreIllegals: true }).value; } catch { return; }
    if (hlCache.size > 200) hlCache.clear();
    hlCache.set(key, html);
  }
  code.innerHTML = html; // hljs escapes the source; the result only adds <span class="hljs-*">
  code.classList.add("hljs");
}

// Wraps each block with its copy button and highlights it. While streaming, a block that is
// still the last node may be unfinished, so it stays plain until something follows it.
function decorate(root, streaming) {
  const pres = [...root.querySelectorAll("pre")];
  for (const pre of pres) {
    const code = pre.querySelector("code");
    const open = streaming && pre === pres.at(-1) && root.lastElementChild.contains(pre);
    if (code && !open) highlight(code);
    const box = make("div", "code");
    const btn = make("button", "code-copy");
    btn.type = "button";
    btn.setAttribute("aria-label", t.app.copyCode);
    btn.innerHTML = '<svg><use href="#i-copy"/></svg>';
    pre.replaceWith(box);
    box.append(pre, btn);
  }
}

// Re-render into `el` by block: unchanged top-level nodes stay put (so a text selection in
// earlier paragraphs survives the stream) and only the changed or new ones are swapped in.
function patch(el, md, streaming) {
  const tpl = document.createElement("template");
  tpl.innerHTML = render(md);
  decorate(tpl.content, streaming);
  const next = [...tpl.content.childNodes];
  next.forEach((node, i) => {
    const old = el.childNodes[i];
    if (!old) el.append(node);
    else if (!old.isEqualNode(node)) old.replaceWith(node);
  });
  while (el.childNodes.length > next.length) el.lastChild.remove();
}

function updateSend() {
  const empty = draft.value.trim() === "";
  const stop = busy && empty;
  sendBtn.setAttribute("aria-disabled", String(!busy && empty && !attached.length && !mentions.length));
  sendBtn.setAttribute("aria-label", stop ? t.app.stop : busy ? t.app.queue : t.app.send);
  sendBtn.querySelector("use").setAttribute("href", stop ? "#i-stop" : "#i-arrow-up");
}

// While busy the button stops the reply, unless there is text: then it queues it.
function setBusy(on) {
  busy = on;
  composer.classList.toggle("busy", on);
  mascot.setReading(on);
  updateSend();
  refreshActions();
  markActive();
}

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// FLIP: the composer jumps between the middle of the home and the bottom of the chat (or moves
// when the queue appears); play that jump backwards from where it was. `translate` leaves the
// entrance's `transform` alone. `change` runs between the measures. The previous flip is
// cancelled after `first` is read, so an interrupted one restarts from where it visibly was.
let flipAnim = null;
function withFlip(change) {
  const first = composer.getBoundingClientRect();
  flipAnim?.cancel();
  flipAnim = null;
  change();
  if (reduceMotion()) return;
  const last = composer.getBoundingClientRect();
  const dx = first.left - last.left;
  const dy = first.top - last.top;
  if (!dx && !dy) return;
  flipAnim = composer.animate(
    { translate: [`${dx}px ${dy}px`, "0 0"] },
    { duration: 420, easing: "cubic-bezier(.22, 1, .36, 1)" },
  );
}

// Reply done: the rim flares once.
function pulseRim() {
  if (reduceMotion()) return;
  composer.classList.remove("pulse");
  void composer.offsetWidth; // restart the animation if one is still running
  composer.classList.add("pulse");
}
composer.addEventListener("animationend", (e) => {
  if (e.animationName === "rim-pulse") composer.classList.remove("pulse");
});

// The agent is fixed per conversation: switching mid-chat would talk to a new session
// that never saw the earlier messages. `also` is layout work (clearing the draft) that must
// land in the same FLIP, or the measured jump includes the textarea shrinking. `instant` skips
// the FLIP.
// In a conversation the agent and mode switches hide (they are fixed there) and the folder chip
// moves from above the text into the bar, so the composer drops to two short rows.
function placeProject(on) {
  const wrap = $("#project-wrap");
  if (on) $("#attach").after(wrap);
  else draft.before(wrap);
}
function setChatting(on, also, instant) {
  const apply = () => {
    also?.();
    main.classList.toggle("chatting", on);
    placeProject(on);
  };
  if (instant) {
    // Opening a saved conversation: the thread is already there, nothing to fly in from.
    flipAnim?.cancel();
    flipAnim = null;
    apply();
  } else {
    withFlip(apply);
  }
  seg.setAttribute("aria-disabled", String(on));
  codeLock(on);
  if (on) seg.dataset.tip = t.app.agentFixed;
  else delete seg.dataset.tip;
}

const nearBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;

// Replies only follow the bottom when you are already there; this brings you back.
const toEnd = $("#to-end");
toEnd.setAttribute("aria-label", t.app.toEnd);
toEnd.dataset.tip = t.app.toEnd;
const syncToEnd = () => (toEnd.hidden = !chatting() || nearBottom());
thread.addEventListener("scroll", syncToEnd, { passive: true });
addEventListener("resize", syncToEnd);
toEnd.addEventListener("click", () => {
  thread.scrollTo({ top: thread.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  draft.focus({ preventScroll: true });
});

function addMessage(role, text, restored, files = [], skills = []) {
  const el = document.createElement("div");
  el.className = `msg ${role}${restored ? " restored" : ""}`;
  if (role === "user") {
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (skills.length || files.length) {
      const chips = chipList(files, false);
      chips.prepend(...skills.map(skillChip));
      bubble.append(chips);
    }
    if (text) bubble.append(text);
    el.append(bubble);
    raw.set(el, text);
  }
  thread.append(el);
  if (role === "user") addActions(el, "user");
  thread.scrollTop = thread.scrollHeight;
  return el;
}

// ---------- Message actions. The toolbar is a sibling under the message, not a child: patch()
// rewrites the message's own children on every frame of a stream.
const raw = new WeakMap(); // message element -> its source text (markdown for the agent)

function actBtn(act, label, icon) {
  const b = make("button", "icon-btn");
  b.type = "button";
  b.dataset.act = act;
  b.setAttribute("aria-label", label);
  b.dataset.tip = label;
  b.innerHTML = `<svg><use href="#${icon}"/></svg>`;
  return b;
}

function addActions(el, role) {
  const bar = make("div", `msg-actions ${role}`);
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", t.app.messageActions);
  bar.msg = el;
  bar.append(actBtn("copy", t.common.copy, "i-copy"));
  bar.append(role === "user" ? actBtn("edit", t.common.edit, "i-edit") : actBtn("regen", t.app.regenerate, "i-refresh"));
  if (role === "user") bar.append(actBtn("rewind", t.app.rewindHere, "i-undo"));
  el.after(bar);
  refreshActions();
}

// Edit and regenerate only apply to the last turn, and not while an answer is streaming.
function refreshActions() {
  const bars = [...thread.querySelectorAll(".msg-actions")];
  const lastUser = bars.findLast((b) => b.classList.contains("user"));
  const lastAgent = bars.findLast((b) => b.classList.contains("assistant"));
  for (const b of bars) {
    b.querySelector('[data-act="copy"]').hidden = !raw.get(b.msg);
    const edit = b.querySelector('[data-act="edit"]');
    if (edit) edit.hidden = busy || b !== lastUser;
    const rewind = b.querySelector('[data-act="rewind"]');
    if (rewind) rewind.hidden = busy || !openId;
    const regen = b.querySelector('[data-act="regen"]');
    if (regen) regen.hidden = busy || b !== lastAgent;
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* no clipboard permission in this webview: fall back below */ }
  const ta = make("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* ok stays false */ }
  ta.remove();
  return ok;
}

const toastEl = $("#toast");
let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.setAttribute("data-open", "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.removeAttribute("data-open"), 2800);
}

async function copyWithToast(text) {
  toast((await copyText(text)) ? t.common.copied : t.common.copyFailed);
}

// Regenerate and edit both redo the last turn: the history from the last user message on is
// dropped (Rust resumes the agent's session at the reply before it while that is still cached,
// or restarts it from the chat's text: see Store::truncate) and the text is sent again.
let redoing = false;
async function redo(newText) {
  const id = openId;
  if (!id || busy || redoing) return;
  redoing = true;
  try {
    const { messages } = await invoke("conv_get", { id });
    const last = messages.findLast((m) => m.role === "user");
    if (!last) return;
    await invoke("conv_truncate", { id, from: last.id });
    if (id !== openId) return;
    const users = thread.querySelectorAll(".msg.user");
    const first = users[users.length - 1];
    while (first.nextSibling) first.nextSibling.remove();
    first.remove();
    refreshActions();
    send(newText ?? last.content);
  } catch (e) {
    toast(t.app.redoFailed({ error: e }));
  } finally {
    redoing = false;
  }
}

// t.app.rewindHere: asked inline under the message. The turn and what came after go, the files
// return to how they were before it (Código mode), and the message goes back to the box to edit.
function askRewind(bar) {
  const open = bar.nextElementSibling?.classList.contains("msg-ask");
  if (open) bar.nextElementSibling.remove();
  bar.classList.toggle("asking", !open);
  if (open) return;
  const ask = make("div", "msg-ask");
  ask.append(make("span", "", codeState.mode === "code"
    ? t.app.rewindAskCode
    : t.app.rewindAsk));
  const yes = make("button", "btn sm danger", t.app.rewind);
  const no = make("button", "btn sm", t.common.cancel);
  yes.type = no.type = "button";
  no.addEventListener("click", () => askRewind(bar));
  yes.addEventListener("click", () => rewind(bar.msg));
  ask.append(yes, no);
  bar.after(ask);
  no.focus({ preventScroll: true });
}

async function rewind(msg) {
  const id = openId;
  if (!id || busy || redoing) return;
  redoing = true;
  try {
    const index = [...thread.querySelectorAll(".msg.user")].indexOf(msg);
    const { messages } = await invoke("conv_get", { id });
    const target = messages.filter((m) => m.role === "user")[index];
    if (!target) return;
    const done = await invoke("conv_rewind", { id, from: target.id });
    if (id !== openId) return;
    while (msg.nextSibling) msg.nextSibling.remove();
    msg.remove();
    draft.value = target.content;
    autosize();
    draft.focus();
    refreshActions();
    invoke("conv_get", { id }).then((d) => id === openId && setTotals(d.totals));
    addNotice(done.files
      ? (done.resumed ? t.app.rewoundFilesKept : t.app.rewoundFiles)
      : (done.resumed ? t.app.rewoundKept : t.app.rewound));
    dockRefresh();
  } catch (e) {
    toast(t.app.rewindFailed({ error: e }));
  } finally {
    redoing = false;
  }
}

function startEdit(msg) {
  if (busy || msg.classList.contains("editing")) return;
  const bubble = msg.querySelector(".bubble");
  const box = make("div", "msg-edit");
  const ta = make("textarea");
  ta.value = raw.get(msg);
  ta.setAttribute("aria-label", t.app.editMessage);
  const bar = make("div", "msg-edit-bar");
  const cancel = make("button", "btn", t.common.cancel);
  const save = make("button", "btn primary", t.app.saveRegen);
  cancel.type = save.type = "button";
  bar.append(cancel, save);
  box.append(ta, bar);
  msg.classList.add("editing");
  bubble.hidden = true;
  msg.append(box);
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  const close = () => {
    box.remove();
    bubble.hidden = false;
    msg.classList.remove("editing");
  };
  const commit = () => {
    const v = ta.value.trim();
    if (!v) return;
    close();
    redo(v);
  };
  cancel.addEventListener("click", close);
  save.addEventListener("click", commit);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); commit(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  });
}

thread.addEventListener("click", (e) => {
  const codeBtn = e.target.closest(".code-copy");
  if (codeBtn) {
    const code = codeBtn.parentElement.querySelector("pre");
    copyText(code.textContent).then((ok) => {
      if (!ok) return toast(t.common.copyFailed);
      codeBtn.dataset.done = "";
      setTimeout(() => delete codeBtn.dataset.done, 1200);
    });
    return;
  }
  const btn = e.target.closest(".msg-actions [data-act]");
  if (!btn) return;
  const msg = btn.parentElement.msg;
  if (btn.dataset.act === "copy") copyWithToast(raw.get(msg) ?? "");
  else if (btn.dataset.act === "regen") redo();
  else if (btn.dataset.act === "edit") startEdit(msg);
  else if (btn.dataset.act === "rewind") askRewind(btn.parentElement);
});

function copyLastReply() {
  const last = [...thread.querySelectorAll(".msg.assistant")].findLast((m) => raw.get(m));
  if (last) copyWithToast(raw.get(last));
}

function addError(el, message) {
  const note = document.createElement("div");
  note.className = "msg-error";
  note.setAttribute("role", "alert");
  note.textContent = message;
  el.append(note);
  // A usage limit: offer the agent's other accounts, one click away.
  const agent = convAgent ?? currentAgent();
  if (/limit|429|quota|rate/i.test(message)) {
    for (const a of accountsOf(agent).filter((x) => x.id !== pickedAccount(agent))) {
      const b = make("button", "btn sm", t.app.switchTo({ name: a.label }));
      b.type = "button";
      b.addEventListener("click", () => {
        pickAccount(agent, a.id);
        b.remove();
        addNotice(t.app.nowUsing({ name: a.label }));
      });
      note.append(" ", b);
      // Other chats side by side hit the same limit: one click moves them all.
      if (top.frames.length) {
        const all = make("button", "btn sm", t.app.switchAllTo({ name: a.label }));
        all.type = "button";
        all.addEventListener("click", () => {
          pickAccountEverywhere(agent, a.id);
          b.remove();
          all.remove();
          addNotice(t.app.nowUsing({ name: a.label }));
        });
        note.append(" ", all);
      }
    }
  }
}

// A muted line, above the reply being streamed when there is one (it arrives before the text).
function addNotice(text) {
  const note = make("div", "msg-notice");
  // A URL in a notice (Remote Control's link) is clickable; onLink opens it in the browser.
  text.split(/(https?:\/\/[^\s]*[^\s.,;:)])/).forEach((part, i) => {
    if (i % 2 === 0) return note.append(part);
    const a = make("a", "", part);
    a.href = part;
    note.append(a);
  });
  if (reply) reply.el.before(note);
  else thread.append(note);
}

// Deltas arrive faster than frames; re-render the markdown at most once per frame.
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (!reply) return;
    const stick = nearBottom();
    patch(reply.el, reply.text, true);
    if (stick) thread.scrollTop = thread.scrollHeight;
    // Growth below the fold fires no scroll event.
    syncToEnd();
  });
}

// `make` is defined further down; these run at load, before it exists.
const queueHint = document.createElement("div");
queueHint.className = "queue-hint";
const queueNow = document.createElement("button");
queueNow.className = "btn sm queue-now";
queueNow.textContent = t.app.sendNow;
queueNow.type = "button";
queueNow.dataset.tip = t.app.sendNowTip;
queueNow.addEventListener("click", () => sendNow());
const queueHintText = document.createElement("span");
queueHintText.textContent = t.app.queueHint;
queueHint.append(queueHintText, queueNow);

// Cuts the turn short (thinking or writing) and sends the queue at once. Claude keeps what it
// had written in its context, as with any stop.
let sendingNow = false;
function sendNow() {
  if (!busy) return;
  const text = draft.value.trim();
  if (text) {
    queue.push(text);
    draft.value = "";
    autosize();
    renderQueue();
  }
  if (!queue.length) return;
  sendingNow = true;
  stopReply();
}

// The queue only grows or empties, so only new items are added (and only they animate in).
function renderQueue() {
  withFlip(() => {
    const shown = queueEl.querySelectorAll(".queued-item").length;
    if (queue.length < shown) queueEl.replaceChildren();
    for (const text of queue.slice(queue.length < shown ? 0 : shown)) {
      const item = document.createElement("div");
      item.className = "queued-item";
      item.textContent = text;
      queueEl.append(item);
    }
    if (queue.length) queueEl.append(queueHint);
    queueEl.hidden = queue.length === 0;
  });
}

// The queue goes back in front of whatever is already in the draft, never over it.
function editQueue() {
  draft.value = [...queue.splice(0), draft.value].filter((t) => t.trim()).join("\n\n");
  renderQueue();
  autosize();
  draft.setSelectionRange(draft.value.length, draft.value.length);
}

// Compact in the UI locale: 1900 reads "1.9K" (en) or "1,9 mil" (pt-BR). Only what the agent
// reported is shown.
const tokenFmt = new Intl.NumberFormat(LOCALE_TAG, { notation: "compact", maximumFractionDigits: 1 });
// One number for what the turn cost the plan: cache reads weigh what they are priced at, a
// twentieth of fresh input on Claude's Opus and Sonnet 5.5, a fortieth on Fable 5.2, a tenth
// elsewhere. The CLI rereads the whole context from cache on every model call (a tool-using
// turn makes several), so counted in full a normal coding turn read "200K tokens". The split
// stays in the tooltip.
function cacheShare() {
  const agent = convAgent ?? currentAgent();
  if (agent !== "claude") return 10;
  return { fable: 40, haiku: 10 }[pickedModel(agent)] ?? 20;
}
const usageTotal = (u) => u.tokensIn + u.cacheWrite + u.tokensOut + Math.round(u.cacheRead / cacheShare());
const usageLine = (u) => t.app.tokens({ n: tokenFmt.format(usageTotal(u)) });
const usageTip = (u) => t.app.usageTip({
  fresh: tokenFmt.format(u.tokensIn + u.cacheWrite),
  out: tokenFmt.format(u.tokensOut),
  cache: tokenFmt.format(u.cacheRead),
});

let convTotals = null; // sum of the open conversation's reported usage, or null
const ctxById = new Map(); // conversation id -> its last context report, for this run of the app
function setTotals(u) {
  convTotals = u;
  const tb = $("#tb-usage");
  tb.hidden = !u;
  tb.textContent = u ? t.app.chatTokens({ n: tokenFmt.format(usageTotal(u)) }) : "";
  tb.title = u ? usageTip(u) : "";
}
function addUsage(el, u) {
  if (!u) return;
  const line = make("div", "msg-usage", usageLine(u));
  line.title = usageTip(u);
  el.append(line);
}

function finish(error, usage) {
  if (!reply) return;
  const { el, text } = reply;
  thinkEnd();
  spinStop();
  reply = null;
  thread.setAttribute("aria-busy", "false");
  el.classList.remove("streaming");
  if (text) patch(el, text);
  else if (!error) el.remove(); // stopped before any text came
  if (usage && text) {
    addUsage(el, usage);
    setTotals(
      Object.fromEntries(
        ["tokensIn", "cacheWrite", "cacheRead", "tokensOut"].map((k) => [k, (convTotals?.[k] ?? 0) + usage[k]]),
      ),
    );
  }
  if (error) addError(el, error);
  if (text || error) {
    raw.set(el, text);
    addActions(el, "assistant");
  }
  expirePermissions();
  setBusy(false);
  dockRefresh();
  refreshUsage(currentAgent()); // the turn just wrote fresh limits to the CLI's own log
  // After a stop or a failure the user decides what happens to the queue; otherwise it goes.
  if (queue.length && (error || (stopping && !sendingNow))) editQueue();
  else if (queue.length) send(queue.splice(0).join("\n\n"));
  renderQueue();
  stopping = false;
  sendingNow = false;
}

// What a send carries besides the message. Remote Control starts Claude with the same, so the
// next send does not restart it (and change its link).
function picks(agent) {
  let mcps = [];
  try { mcps = JSON.parse(store.get("facet.leanCode.mcps") || "[]"); } catch {}
  return {
    model: pickedModel(agent) || null,
    opts: {
      autocompact: store.get("facet.autocompact") === "off" ? null : "auto",
      terse: store.get("facet.terse") !== "off",
      rtk: store.get("facet.rtk") !== "off",
      lean: store.get("facet.leanCode") !== "off",
      auto: store.get("facet.autoMode") !== "off",
      mcps,
      noSubagents: store.get("facet.subagents") === "off",
      lightenIdle: store.get("facet.lightenIdle") !== "off",
      idleCompact: store.get("facet.idleCompact") === "on", // off unless turned on
      web: store.get("facet.chatWeb") === "on", // off unless turned on
      account: pickedAccount(agent),
      effort: pickedEffort(agent) || null,
    },
  };
}

// The reply bubble a turn streams into, whoever sent the message.
function beginReply() {
  reply = { el: addMessage("assistant", ""), text: "", all: "" };
  reply.el.classList.add("streaming");
  // The thread is a live region: while streaming, announce once when done, not every frame.
  thread.setAttribute("aria-busy", "true");
  setBusy(true);
  spinStart();
}

async function send(queued) {
  const text = queued ?? draft.value.trim();
  if (!text && !(queued === undefined && (attached.length || mentions.length))) return;
  if (busy && queued === undefined && (pickedSkills.length || mentions.length)) return attachError(t.app.waitSkills);
  if (busy) {
    // Only text waits in the queue; files stay in the tray until the reply ends.
    if (!text) return attachError(t.app.waitAttach);
    queue.push(text);
    renderQueue();
    draft.value = "";
    autosize();
    return;
  }
  if (!codeReady()) return;
  const agent = convAgent ?? currentAgent();
  convAgent = agent;
  setChatting(true, queued === undefined ? () => {
    draft.value = "";
    autosize();
  } : undefined);
  const files = queued === undefined ? attached.splice(0) : [];
  const skills = queued === undefined ? pickedSkills.splice(0) : [];
  for (const name of namedSkills(text)) if (!skills.includes(name)) skills.push(name);
  const ments = queued === undefined ? mentions.splice(0) : [];
  renderChips();
  const shown = [...files, ...ments.filter((m) => !m.big).map((m) => ({ name: m.path, size: m.size, kind: "text" }))];
  addMessage("user", text, false, shown, skills);
  beginReply();
  const { model, opts } = picks(agent);
  const attachments = files.map(({ name, mime, data }) => ({ name, mime, data_base64: data }));
  const mine = conv;
  const mineId = openId; // read now: the user may open another conversation while mentions load
  const code = codeArgs();
  sending = readMentions(ments)
    .then((extra) => invoke("send", { conv, id: mineId, agent, text, model, opts: { ...opts, skills, attachments: [...attachments, ...extra], code } }))
    .then((id) => {
      if (conv !== mine) {
        // The user moved on before the conversation had an id; it runs in the background now.
        const e = bg.get(mine);
        if (e) e.id = id;
        markActive();
        return;
      }
      openId = id;
      termRekey(id);
      markActive();
      syncTitle();
      // A worktree is made on the first message; the panel needs to read from it.
      if (codeState.mode === "code") invoke("ws_dir", { id }).then((d) => { if (d && conv === mine) { codeState.dir = d; dockSync(); } });
    })
    .catch((e) => finish(String(e)));
  await sending;
}

// What every conversation reports about its agent, whichever is on screen.
function sharedEvent(agent, payload) {
  switch (payload.kind) {
    case "model":
      models[agent].name = payload.name;
      models[agent].value = payload.value; // the alias really running, for warnModelSwitch
      if (payload.options.length) {
        models[agent].options = payload.options;
        store.set(`facet.modelopts.${agent}`, JSON.stringify(payload.options)); // for the Settings default
      }
      if (agent === currentAgent()) renderModel();
      return true;
    case "effort":
      efforts[agent].real = payload.value;
      if (payload.options.length) {
        efforts[agent].options = payload.options;
        store.set(`facet.effortopts.${agent}`, JSON.stringify(payload.options));
      }
      if (agent === currentAgent()) renderModel();
      return true;
    case "usage":
      // Each account has its own limits: only the picked one's go in the bar.
      if (payload.account && payload.account !== pickedAccount(agent)) return true;
      setUsage(agent, normWindows(payload.windows));
      if (agent === currentAgent()) renderUsage();
      document.dispatchEvent(new Event("facet:usage"));
      return true;
  }
  return false;
}

listen("chat", ({ payload }) => {
  if (payload.conv !== conv) return bgEvent(payload);
  const agent = convAgent ?? currentAgent();
  if (sharedEvent(agent, payload)) return;
  switch (payload.kind) {
    case "delta":
      if (!reply) return;
      thinkEnd();
      mascot.setWorking(false);
      reply.text += payload.text;
      reply.all += payload.text;
      queueRender();
      break;
    case "notice":
      addNotice(payload.text);
      break;
    // A message typed in the Claude app or at claude.ai, over Remote Control.
    case "remoteturn":
      addMessage("user", payload.text, false);
      beginReply();
      break;
    case "remote":
      remoteUrl = payload.url ?? null;
      if (payload.url) addNotice(t.app.remoteRelinked({ url: payload.url }));
      else if (payload.error) addNotice(t.app.remoteDropped({ error: payload.error }));
      else addNotice(t.app.remoteEnded);
      break;
    case "lightened":
      addNotice(t.app.lightenedIdle({ k: Math.round(payload.used / 1000) }));
      break;
    case "compacted":
      ctxById.delete(payload.id);
      setContext(null);
      addNotice(t.app.compactedIdle({ k: Math.round(payload.used / 1000) }));
      break;
    case "thinking":
      thinkDelta(payload.text);
      break;
    case "context":
      if (payload.id) ctxById.set(payload.id, { ...payload, at: Date.now() });
      setContext(payload);
      break;
    case "tool":
    case "agent":
      if (payload.kind === "tool") mascot.setWorking(payload.status === "running" || payload.status === "pending");
      thinkEnd();
      codeEvent(payload);
      break;
    case "setup":
    case "permission":
      codeEvent(payload);
      break;
    default: {
      const text = reply?.text ?? "";
      const stopped = stopping;
      finish(payload.kind === "error" ? payload.message : null, payload.usage);
      if (payload.kind !== "error") {
        pulseRim();
        if (!stopped) {
          mascot.happy();
          notifyDone(agent, text);
        }
      } else {
        mascot.error();
        if (payload.auth) document.dispatchEvent(new CustomEvent("facet:auth", { detail: agent }));
      }
    }
  }
});

async function stopReply() {
  stopping = true;
  // The stop must reach the agent after the prompt it stops, not before.
  await sending;
  if (openId) invoke("cancel", { id: openId });
}

// Only when the window is in the background: in front, the reply itself is the notice.
async function notifyDone(agent, text) {
  if (store.get("facet.notify") === "off" || top.document.hasFocus()) return;
  const body = text.replace(/[`*_#>~[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
  try {
    const n = window.__TAURI__.notification;
    if (!(await n.isPermissionGranted()) && (await n.requestPermission()) !== "granted") return;
    n.sendNotification({ title: AGENT_NAMES[agent], body: body || t.app.replyReady });
  } catch { /* a missing notification service must not affect the chat */ }
}

sendBtn.addEventListener("click", () => {
  if (busy && draft.value.trim() === "") stopReply();
  else send();
});
draft.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && busy && !e.isComposing) {
    e.preventDefault();
    sendNow();
  } else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  } else if (e.key === "ArrowUp" && queue.length && draft.selectionStart === 0) {
    e.preventDefault();
    editQueue();
  }
});

$("#attach").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  addFiles([...fileInput.files]);
  fileInput.value = ""; // so picking the same file again still fires `change`
});
draft.addEventListener("paste", async (e) => {
  const d = e.clipboardData;
  // Some webviews list a pasted image only among the items, not in `files`.
  const files = [...(d?.files ?? [])];
  if (!files.length) {
    for (const item of d?.items ?? []) if (item.kind === "file" && item.getAsFile()) files.push(item.getAsFile());
  }
  if (files.length) {
    e.preventDefault();
    return addFiles(files);
  }
  if (d?.getData("text/plain")) return; // plain text pastes normally
  // WebKitGTK passes no image at all: a paste with nothing in it may be a screenshot (src/clip.rs).
  e.preventDefault();
  const png = await invoke("clipboard_image").catch(() => null);
  if (!png) return;
  const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
  addFiles([new File([bytes], `${t.app.pasted}.png`, { type: "image/png" })]);
});
// Native file drops are off in tauri.conf.json (dragDropEnabled), so the page gets them. Files
// dropped anywhere on the chat are attached, not only on the composer: the thread is the big
// target people aim at. The composer lights up as the place they land.
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
main.addEventListener("dragover", (e) => {
  if (!hasFiles(e) || main.classList.contains("settings")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  composer.classList.add("drop");
});
main.addEventListener("dragleave", (e) => {
  if (!main.contains(e.relatedTarget)) composer.classList.remove("drop");
});
// A file dropped anywhere else would otherwise make the webview navigate to it.
for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => e.preventDefault());
main.addEventListener("drop", (e) => {
  composer.classList.remove("drop");
  if (!hasFiles(e) || main.classList.contains("settings")) return;
  e.preventDefault();
  // Some sources (a browser tab, some file managers) list the file only among the items.
  const d = e.dataTransfer;
  const files = d.files.length ? [...d.files] : [...d.items].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean);
  addFiles(files);
});

// Links must not navigate the app's only window away from the chat: web links go to the system
// browser, anything else does nothing. The middle button (auxclick) would navigate too.
function onLink(e) {
  const a = e.target.closest?.("a[href]");
  if (!a) return;
  e.preventDefault();
  if (e.type === "auxclick" && e.button !== 1) return;
  if (/^(https?:|mailto:)/i.test(a.getAttribute("href"))) invoke("open_url", { url: a.href }).catch(() => {});
}
document.addEventListener("click", onLink);
document.addEventListener("auxclick", onLink);

// Drops everything about the conversation on screen; the caller says what comes next.
function resetThread() {
  stashLeaving();
  for (const k of Object.keys(accountPick)) delete accountPick[k]; // a new conversation: the active account
  conv = ++convSeq;
  convAgent = null;
  openId = null;
  remoteUrl = null;
  termDrop("draft"); // a new chat never inherits the last new chat's shell
  reply = null;
  thread.setAttribute("aria-busy", "false");
  stopping = false;
  sendingNow = false;
  queue.length = 0;
  attached.length = 0;
  pickedSkills.length = 0;
  mentions.length = 0;
  renderChips();
  renderQueue();
  thread.replaceChildren();
  toEnd.hidden = true;
  resetCode();
  setBusy(false);
  setTitle(null);
  setTotals(null);
  setContext(null);
  spinStop();
  markActive();
}

async function newChat() {
  resetThread();
  // Going back home happens many times a day (and from Ctrl+N): no composer flight and no
  // staggered rise, only a short fade (.main.back). The full entrance is for app launch.
  main.classList.add("back");
  setChatting(false, () => {
    draft.value = "";
    autosize();
  }, true);
  draft.focus();
}
$("#new-chat").addEventListener("click", newChat);

// ---------- History (the list in the sidebar; Rust writes it, see src/store.rs)
const make = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
};
const convListEl = $("#conv-list");
const searchBtn = $("#search-btn");
const searchBox = $("#sb-search");
const searchInput = $("#sb-q");
const convMenu = $("#conv-menu");
const tbTitle = $(".tb-title");
const tbMore = $("#tb-more");
const tbMenu = $("#tb-menu");
let openId = null; // history id of the open conversation; null until its first message
let openTitle = null;
let convs = [];
let known = null; // ids already shown, so only new rows animate in (null: first load, no motion)
let query = "";
let listSeq = 0;
let editing = null; // row being renamed or asked to confirm; the list waits for it to finish
let listDirty = false;

const currentTitle = () => openTitle ?? t.common.newChat;
function setTitle(title) {
  openTitle = title;
  // The settings view owns the title bar while it is open (agents.js restores it).
  if (!main.classList.contains("settings")) tbTitle.textContent = currentTitle();
}

async function syncTitle() {
  const id = openId;
  if (!id) return setTitle(null);
  const hit = convs.find((c) => c.id === id);
  if (hit) return setTitle(hit.title);
  // A search can hide the open conversation from the list.
  try {
    const { conv: c } = await invoke("conv_get", { id });
    if (id === openId) setTitle(c.title);
  } catch { /* deleted meanwhile */ }
}

function markActive() {
  tbMore.hidden = !openId;
  for (const row of convListEl.querySelectorAll(".conv")) {
    const on = row.dataset.id === openId;
    row.classList.toggle("active", on);
    if (on) row.querySelector(".conv-main").setAttribute("aria-current", "true");
    else row.querySelector(".conv-main").removeAttribute("aria-current");
    const state = convState(row.dataset.id);
    row.dataset.state = state;
    const dot = row.querySelector(".conv-dot");
    dot.dataset.tip = STATE_TIP[state] ?? "";
    dot.setAttribute("aria-label", STATE_TIP[state] ?? "");
  }
  window.facetSaveLayout?.();
  // A split pane has no sidebar of its own: it tells the main page what its conversation is
  // doing, so the dot shows there too.
  if (window.facetPane) {
    const own = typeof pending !== "undefined" && pending.length ? "needs" : busy || agentsBusy() ? "running" : "";
    window.parent.facetPaneState?.(window.facetPane.index, openId, own);
  }
}
// pane index -> { id, state }, reported by the split panes (markActive above). A function, not
// a const: markActive can run while this file is still loading.
function paneStates() {
  return (window.facetPaneStates ??= new Map());
}
window.facetPaneState = (pane, id, state) => {
  if (state && id) paneStates().set(pane, { id, state });
  else paneStates().delete(pane);
  markActive();
};

// ---------- Conversations running in the background. Leaving a conversation mid-answer does
// not stop it: Rust keeps its session and saves the reply. The view keeps what the answer looks
// like so far (`bg`, by view number) to show it again, and the sidebar shows who is doing what.
const bg = new Map(); // conv -> { conv, id, agent, text, busy, done, perms, queue }
const STATE_TIP = { running: t.app.replying, unread: t.app.replyReady, needs: t.app.needsPermission };

// Background subagents keep working after the turn ends (code.js keeps them).
function agentsBusy() {
  return typeof agents !== "undefined" && [...agents.values()].some((a) => !a.end);
}
function convState(id) {
  for (const p of paneStates().values()) if (p.id === id) return p.state;
  if (id === openId) return busy || agentsBusy() ? "running" : "";
  const e = [...bg.values()].find((x) => x.id === id);
  if (!e) return "";
  return e.perms.length ? "needs" : e.busy ? "running" : e.done ? "unread" : "";
}

// The conversation on screen is about to be replaced while it answers.
function stashLeaving() {
  if (!busy) return;
  bg.set(conv, {
    conv, id: openId, agent: convAgent ?? currentAgent(), text: reply?.all ?? "", busy: true, done: false,
    perms: pending.map((p) => p.ev).filter(Boolean), queue: [...queue],
  });
}

function bgEvent(p) {
  const e = bg.get(p.conv);
  if (!e) return; // a view that is gone for good
  e.id ??= p.id;
  if (sharedEvent(e.agent, p)) return;
  switch (p.kind) {
    case "context": if (p.id) ctxById.set(p.id, { ...p, at: Date.now() }); return;
    case "delta": e.text += p.text; break;
    case "permission": e.perms.push(p); break;
    case "remoteturn":
      e.busy = true;
      e.done = false;
      e.text = "";
      break;
    case "done":
    case "error":
      e.busy = false;
      e.done = true;
      e.perms = [];
      if (p.kind === "done") notifyDone(e.agent, e.text);
      break;
    default: return; // tool rows, notices and setup output are only drawn on screen
  }
  markActive();
}

// Coming back to a conversation that kept running: the history shows what was saved, and the
// answer in progress picks up where the view left off.
function resumeLive(e) {
  if (e.busy) {
    reply = { el: addMessage("assistant", "", true), text: e.text, all: e.text };
    reply.el.classList.add("streaming");
    if (e.text) patch(reply.el, e.text, true);
    thread.setAttribute("aria-busy", "true");
    setBusy(true);
    spinStart();
    for (const p of e.perms) codeEvent(p);
  }
  if (e.queue.length) {
    queue.push(...e.queue);
    renderQueue();
    if (!e.busy) send(queue.splice(0).join("\n\n"));
  }
}

const dayStart = (daysAgo) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
};
function groupOf(ms) {
  if (ms >= dayStart(0)) return t.app.today;
  if (ms >= dayStart(1)) return t.app.yesterday;
  if (ms >= dayStart(7)) return t.app.last7;
  return t.app.older;
}

function convRow(c, enter) {
  const row = make("div", enter ? "conv enter" : "conv");
  row.dataset.id = c.id;
  if (c.worktree) row.dataset.worktree = "1";
  const agent = AGENT_NAMES[c.agent] ? c.agent : "claude";
  const main = make("button", "conv-main");
  main.type = "button";
  main.innerHTML = `<svg class="glyph"><use href="#g-${agent}"/></svg>`;
  main.append(make("span", "conv-title", c.title));
  const dot = make("i", "conv-dot");
  dot.setAttribute("role", "img");
  main.append(dot);
  const acts = make("div", "conv-actions");
  acts.innerHTML = '<button class="icon-btn" type="button" data-act="rename" aria-label="' + t.app.renameChat + '"><svg><use href="#i-edit"/></svg></button>'
    + '<button class="icon-btn" type="button" data-act="delete" aria-label="' + t.app.deleteChat + '"><svg><use href="#i-trash"/></svg></button>';
  const ask = make("div", "conv-confirm");
  ask.append(make("span", "", t.app.deleteAsk));
  for (const [act, label] of [["yes", t.app.yes], ["no", t.app.no]]) {
    const b = make("button", act === "yes" ? "btn sm danger" : "btn sm", label);
    b.type = "button";
    b.dataset.act = act;
    ask.append(b);
  }
  row.append(main, acts, ask);
  return row;
}

// Folded projects, by folder path; the fold is a view preference only.
const foldedProjects = new Set(readCache("facet.projectsFolded"));
function projectGroup(dir, list) {
  const box = make("div", "conv-group project");
  box.setAttribute("role", "group");
  const name = dir.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || dir;
  box.setAttribute("aria-label", name);
  const head = make("button", "project-head");
  head.type = "button";
  head.dataset.tip = dir;
  head.innerHTML = '<svg class="glyph"><use href="#i-folder"/></svg>';
  head.append(make("span", "project-name", name), make("span", "project-count", String(list.length)));
  head.insertAdjacentHTML("beforeend", '<svg class="chev"><use href="#i-chevron"/></svg>');
  const fold = (on) => {
    box.classList.toggle("folded", on);
    head.setAttribute("aria-expanded", String(!on));
  };
  fold(foldedProjects.has(dir));
  head.addEventListener("click", () => {
    if (foldedProjects.has(dir)) foldedProjects.delete(dir);
    else foldedProjects.add(dir);
    store.set("facet.projectsFolded", JSON.stringify([...foldedProjects]));
    fold(foldedProjects.has(dir));
  });
  box.append(head, ...list.map((c) => convRow(c, known !== null && !known.has(c.id))));
  return box;
}

function renderConvs() {
  const focused = convListEl.contains(document.activeElement) ? document.activeElement.closest(".conv")?.dataset.id : null;
  if (!convs.length) {
    const empty = make("div", "empty-row");
    empty.innerHTML = '<svg><use href="#i-chat"/></svg>';
    empty.append(make("span", "", query ? t.app.nothingFound : t.app.noChats));
    convListEl.replaceChildren(empty);
  } else {
    const frag = document.createDocumentFragment();
    // Código conversations by project folder, most recent project first; the rest by date.
    const projects = new Map();
    for (const c of convs) if (c.project) projects.set(c.project, [...(projects.get(c.project) ?? []), c]);
    if (projects.size) frag.append(make("div", "section-label", t.app.projects));
    for (const [dir, list] of projects) frag.append(projectGroup(dir, list));
    let group = null, box = null;
    for (const c of convs.filter((x) => !x.project)) {
      const g = groupOf(c.updatedAt);
      if (g !== group) {
        group = g;
        box = make("div", "conv-group");
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", g);
        box.append(make("div", "section-label", g));
        frag.append(box);
      }
      box.append(convRow(c, known !== null && !known.has(c.id)));
    }
    convListEl.replaceChildren(frag);
  }
  known ??= new Set();
  for (const c of convs) known.add(c.id);
  markActive();
  if (focused) convListEl.querySelector(`.conv[data-id="${focused}"] .conv-main`)?.focus({ preventScroll: true });
}

async function loadConvs() {
  const seq = ++listSeq;
  let list;
  try { list = await invoke("conv_list", { query: query || null }); } catch { return; }
  if (seq !== listSeq) return; // a newer request is on its way
  convs = list;
  if (editing) listDirty = true; // rebuilding rows would drop what the user is typing
  else renderConvs();
  syncTitle();
}

function endEdit() {
  if (!editing) return;
  editing.classList.remove("confirming");
  editing = null;
  if (listDirty) {
    listDirty = false;
    renderConvs();
  }
}

function startRename(row) {
  endEdit();
  editing = row;
  const id = row.dataset.id;
  const title = row.querySelector(".conv-title");
  const input = make("input", "conv-edit");
  input.value = title.textContent;
  input.maxLength = 120;
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", t.app.newChatName);
  row.classList.add("renaming");
  row.append(input);
  input.focus();
  input.select();
  let finished = false;
  const done = (save) => {
    if (finished) return; // Enter removes the input, which blurs it: only the first counts
    finished = true;
    const value = input.value.trim();
    input.remove();
    row.classList.remove("renaming");
    if (save && value && value !== title.textContent) {
      title.textContent = value;
      if (id === openId) setTitle(value);
      invoke("conv_rename", { id, title: value }).catch(loadConvs);
    }
    endEdit();
    if (document.activeElement === document.body) row.querySelector(".conv-main").focus({ preventScroll: true });
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); done(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
  });
  input.addEventListener("blur", () => done(true));
}

function startConfirm(row) {
  endEdit();
  editing = row;
  row.classList.add("confirming");
  row.querySelector('[data-act="no"]').focus({ preventScroll: true });
}

async function deleteConv(id) {
  endEdit();
  // Leave first: the live session must stop writing into a row that is about to go.
  if (id === openId) await newChat();
  for (const [k, e] of bg) if (e.id === id) bg.delete(k);
  termDrop(id);
  // A dirty worktree stops the delete; the reason is shown and the row comes back.
  try { await invoke("conv_delete", { id }); } catch (e) { toast(String(e)); loadConvs(); }
}

async function openConv(id) {
  if (id === openId) return;
  const live = [...bg.values()].find((e) => e.id === id);
  // This view's number for the conversation: the one its events already carry, or the next
  // fresh one (resetThread below takes it). Rust tags a turn still running with it from now on.
  const target = live ? live.conv : convSeq + 1;
  let data, state;
  try {
    state = await invoke("conv_open", { id, conv: target });
    data = await invoke("conv_get", { id });
  } catch {
    loadConvs(); // gone since the list was drawn
    return;
  }
  closeSettings();
  resetThread();
  if (live) bg.delete(live.conv);
  conv = target;
  const { conv: c, messages } = data;
  openId = id;
  remoteUrl = state?.remote ?? null;
  convAgent = c.agent;
  // The agent is fixed per conversation, and so is the model it was last using.
  store.set(`facet.model.${c.agent}`, c.model ?? "");
  models[c.agent].name = null;
  efforts[c.agent].real = null;
  accountPick[c.agent] = c.account ?? "main";
  setAgent(c.agent);
  restoreCode(c);
  setTitle(c.title);
  thread.setAttribute("aria-busy", "true"); // one announcement for the whole history, not per message
  renderHistory(messages);
  setTotals(data.totals);
  setContext(ctxById.get(id));
  thread.setAttribute("aria-busy", "false");
  setChatting(true, undefined, true);
  thread.scrollTop = thread.scrollHeight;
  // Rust's view of the turn wins: it is current even when this window never saw the turn
  // start (another pane sent it) or saw it end.
  if (state?.busy) resumeLive({ busy: true, text: state.text, perms: state.perms, queue: live?.queue ?? [] });
  else if (live) resumeLive({ ...live, busy: false });
  markActive();
  draft.focus();
}

function renderHistory(messages) {
  let lastReply = null; // an error right after a reply belongs under it, as it did live
  for (const m of messages) {
    if (m.role === "user") {
      addMessage("user", m.content, true, m.attachments ?? [], m.skills ?? []);
      lastReply = null;
    } else if (m.role === "agent") {
      lastReply = addMessage("assistant", "", true);
      patch(lastReply, m.content);
      raw.set(lastReply, m.content);
      addActions(lastReply, "assistant");
      addUsage(lastReply, m.usage);
    } else {
      let el = lastReply;
      if (!el) {
        el = addMessage("assistant", "", true);
        addActions(el, "assistant");
      }
      addError(el, m.content);
      lastReply = null;
    }
  }
}

// Row clicks, by delegation: the list is rebuilt often.
convListEl.addEventListener("click", (e) => {
  const row = e.target.closest(".conv");
  if (!row) return;
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act === "rename") startRename(row);
  else if (act === "delete") startConfirm(row);
  else if (act === "yes") deleteConv(row.dataset.id);
  else if (act === "no") { endEdit(); row.querySelector(".conv-main").focus({ preventScroll: true }); }
  else if (e.target.closest(".conv-main")) openConv(row.dataset.id);
});
convListEl.addEventListener("keydown", (e) => {
  const row = e.target.closest(".conv");
  if (!row) return;
  if (e.key === "Escape" && row.classList.contains("confirming")) {
    e.stopPropagation();
    endEdit();
    row.querySelector(".conv-main").focus({ preventScroll: true });
  } else if (e.target.closest(".conv-main")) {
    if (e.key === "F2") { e.preventDefault(); startRename(row); }
    else if (e.key === "Delete") { e.preventDefault(); startConfirm(row); }
  }
});
// Tapping elsewhere withdraws the delete question.
document.addEventListener("pointerdown", (e) => {
  if (editing?.classList.contains("confirming") && !editing.contains(e.target)) endEdit();
});

// Context menu: the same two actions as the hover buttons, for right click and the menu key.
let menuRow = null;
function setConvMenu(open, row, x, y) {
  convMenu.toggleAttribute("data-open", open);
  if (!open) {
    menuRow?.classList.remove("menu-open");
    menuRow = null;
    return;
  }
  menuRow = row;
  row.classList.add("menu-open");
  convMenu.querySelector('[data-act="worktree"]').hidden = !row.dataset.worktree;
  const w = convMenu.offsetWidth, h = convMenu.offsetHeight;
  convMenu.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  convMenu.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  convMenu.querySelector(".menu-item").focus({ preventScroll: true });
}
convListEl.addEventListener("contextmenu", (e) => {
  const row = e.target.closest(".conv");
  if (!row) return;
  e.preventDefault();
  setConvMenu(true, row, e.clientX, e.clientY);
});
convMenu.addEventListener("click", (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  const row = menuRow;
  if (!act || !row) return;
  setConvMenu(false);
  if (act === "rename") startRename(row);
  else if (act === "export") exportConv(row.dataset.id);
  else if (act === "worktree") removeWorktree(row.dataset.id);
  else startConfirm(row);
});
convMenu.addEventListener("keydown", (e) => {
  const items = [...convMenu.querySelectorAll(".menu-item:not([hidden])")];
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step) {
    e.preventDefault();
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  } else if (e.key === "Escape") {
    e.stopPropagation();
    const row = menuRow;
    setConvMenu(false);
    row?.querySelector(".conv-main").focus({ preventScroll: true });
  }
});
document.addEventListener("pointerdown", (e) => {
  if (menuRow && !convMenu.contains(e.target)) setConvMenu(false);
});
addEventListener("blur", () => setConvMenu(false));
$(".sb-scroll").addEventListener("scroll", () => setConvMenu(false));

// ---------- Search (title bar button or Ctrl+K)
function openSearch() {
  setCollapsed(false);
  searchBox.hidden = false;
  searchBtn.setAttribute("aria-expanded", "true");
  searchInput.focus();
  searchInput.select();
}
function closeSearch() {
  if (searchBox.hidden) return;
  searchBox.hidden = true;
  searchBtn.setAttribute("aria-expanded", "false");
  clearTimeout(searchTimer);
  searchInput.value = "";
  if (query) {
    query = "";
    loadConvs();
  }
}
let searchTimer = 0;
searchBtn.addEventListener("click", () => {
  if (searchBox.hidden) openSearch();
  else closeSearch();
});
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    query = searchInput.value.trim();
    loadConvs();
  }, 150);
});
searchInput.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  e.stopPropagation();
  closeSearch();
  searchBtn.focus();
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openSearch();
  }
});

// ---------- Export (Rust writes <title>.md to Downloads) and the title bar's "…" menu
async function exportConv(id) {
  try {
    toast(t.app.savedTo({ path: await invoke("conv_export", { id }) }));
  } catch (e) {
    toast(t.app.exportFailed({ error: e }));
  }
}

function setTbMenu(open) {
  tbMenu.toggleAttribute("data-open", open);
  tbMore.setAttribute("aria-expanded", String(open));
  if (!open) return;
  // Handing off to the agent the chat already uses would only copy it.
  for (const b of tbMenu.querySelectorAll('[data-act="handoff"]')) b.hidden = b.dataset.agent === convAgent;
  // Only Claude has it, and only for a chat that already exists.
  const remote = tbMenu.querySelector('[data-act="remote"]');
  remote.hidden = convAgent !== "claude" || !openId;
  remote.querySelector("span").textContent = remoteUrl ? t.app.remoteOff : t.app.remoteOn;
  const r = tbMore.getBoundingClientRect();
  const w = tbMenu.offsetWidth;
  tbMenu.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
  tbMenu.style.top = `${r.bottom + 6}px`;
  tbMenu.querySelector(".menu-item").focus({ preventScroll: true });
}
tbMore.addEventListener("click", () => setTbMenu(!tbMenu.hasAttribute("data-open")));
tbMenu.addEventListener("click", (e) => {
  const item = e.target.closest("[data-act]");
  if (!item) return;
  setTbMenu(false);
  if (!openId) return;
  if (item.dataset.act === "handoff") handoff(openId, item.dataset.agent);
  else if (item.dataset.act === "remote") toggleRemote();
  else exportConv(openId);
});
tbMenu.addEventListener("keydown", (e) => {
  const items = [...tbMenu.querySelectorAll(".menu-item:not([hidden])")];
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step) {
    e.preventDefault();
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  } else if (e.key === "Escape") {
    e.stopPropagation();
    setTbMenu(false);
    tbMore.focus();
  }
});

// Remote Control (src/claude.rs `set_remote`): the Claude app or claude.ai continue this chat
// in the same Claude process, so a turn from there costs what one sent here does.
async function toggleRemote() {
  const on = !remoteUrl;
  const mine = conv;
  try {
    const { model, opts } = picks("claude");
    const url = await invoke("remote_control", { conv, id: openId, on, name: openTitle || "Facet", model, opts });
    if (conv !== mine) return;
    remoteUrl = url ?? null;
    if (!url) return addNotice(t.app.remoteEnded);
    await copyText(url);
    addNotice(t.app.remoteLinked({ url }));
  } catch (e) {
    toast(t.app.remoteFailed({ error: e }));
  }
}

// A copy of the chat for another agent (src/store.rs `handoff`); the original stays as it was.
async function handoff(id, agent) {
  const name = AGENT_NAMES[agent];
  try {
    await openConv(await invoke("conv_handoff", { id, agent }));
    addNotice(t.app.handedOff({ agent: name }));
  } catch (e) {
    toast(t.app.handoffFailed({ agent: name, error: e }));
  }
}
document.addEventListener("pointerdown", (e) => {
  if (tbMenu.hasAttribute("data-open") && !tbMenu.contains(e.target) && !tbMore.contains(e.target)) setTbMenu(false);
});
addEventListener("blur", () => setTbMenu(false));

// ---------- Shortcuts (listed in Settings; Ctrl+K lives with the search above)
const AGENT_ORDER = Object.keys(AGENT_NAMES);
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.shiftKey) {
    if (k === "c") { e.preventDefault(); copyLastReply(); }
    return;
  }
  if (k === "n") { e.preventDefault(); $("#new-chat").click(); }
  else if (k === "b") { e.preventDefault(); setCollapsed(!app.classList.contains("collapsed")); }
  else if (k === ",") { e.preventDefault(); openSettings(); }
  else if (k >= "1" && k <= String(AGENT_ORDER.length)) {
    e.preventDefault();
    if (!chatting()) setAgent(AGENT_ORDER[Number(k) - 1]);
  }
});

listen("conversations", loadConvs);
loadConvs();

// ---------- Tooltips (mouse and keyboard; aria-disabled controls explain their phase here)
const tip = $("#tip");
let tipTimer = 0;
let tipHiddenAt = 0;

function hideTip() {
  clearTimeout(tipTimer);
  if (!tip.hidden) tipHiddenAt = performance.now();
  tip.hidden = true;
}

function showTip(el, delay) {
  clearTimeout(tipTimer);
  // Moving from one tooltip to the next: no wait and no entrance, like a native toolbar.
  const warm = !tip.hidden || performance.now() - tipHiddenAt < 300;
  tipTimer = setTimeout(() => {
    tip.classList.toggle("instant", warm);
    tip.textContent = el.dataset.tip;
    // Measure from the left edge so a long tip isn't wrapped by its previous position.
    tip.style.left = "0px";
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    // offset* because the entrance animation scales the tip (.96) and would skew its rect.
    const left = Math.max(8, Math.min(r.left + r.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8));
    const above = r.top - tip.offsetHeight - 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${above > 8 ? above : r.bottom + 8}px`;
    tip.dataset.side = above > 8 ? "above" : "below";
  }, warm ? 0 : delay);
}

document.addEventListener("mouseover", (e) => {
  const el = e.target.closest("[data-tip]");
  el ? showTip(el, 350) : hideTip();
});
document.addEventListener("focusin", (e) => {
  const el = e.target.closest("[data-tip]");
  el ? showTip(el, 0) : hideTip();
});
document.addEventListener("focusout", hideTip);
document.addEventListener("mouseleave", hideTip);
document.addEventListener("mousedown", hideTip);

// ---------- Start
const NARROW = 720;
let wasNarrow = innerWidth < NARROW;
setCollapsed(store.get("facet.sidebar") === "closed" || wasNarrow, wasNarrow);
const savedAgent = store.get("facet.agent");
// Place the thumb once Inter has loaded, or its width is measured with the fallback font.
// The entrance (greeting, cards, composer) has played by now: from here on it never replays
// (style.css, html[data-entered]), so resizing or switching modes can't make things blink.
setTimeout(() => { document.documentElement.dataset.entered = ""; }, 1000);
document.fonts.ready.then(() => {
  setAgent(AGENT_ORDER.includes(savedAgent) ? savedAgent : "claude");
  // Enable the slide only after the first placement, so it doesn't animate in from 0.
  requestAnimationFrame(() => {
    seg.classList.add("ready");
    document.body.classList.add("ready");
  });
});
// The thumb's spring must not chase a window being resized: place it without the slide, and
// turn the slide back on once the new position has painted (two frames).
let readyGen = 0;
function snapThumb() {
  const gen = ++readyGen;
  seg.classList.remove("ready");
  placeThumb();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (gen === readyGen) seg.classList.add("ready");
  }));
}
addEventListener("resize", () => {
  // Crossing into a narrow window folds the sidebar away; widening again leaves it to the user.
  const narrow = innerWidth < NARROW;
  if (narrow && !wasNarrow) setCollapsed(true, true);
  wasNarrow = narrow;
});
// The composer also narrows without the window changing (sidebar, side panel, split panes), and
// the agent names fold into icons: the thumb follows the selector's own size.
let segWidth = 0;
new ResizeObserver(([e]) => {
  const w = Math.round(e.contentRect.width);
  if (w === segWidth) return;
  segWidth = w;
  if (seg.classList.contains("ready") || readyGen) snapThumb();
}).observe(seg);
