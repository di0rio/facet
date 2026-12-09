// Agent setup UI: install/login status, the official login flows and the settings view.
// src/agents.rs does the work; this file never sees a credential, only "installed",
// "logged in" and the CLI's own output lines (a URL, a code). Uses globals from app.js.
"use strict";

const AGENT_IDS = ["claude", "codex", "gemini", "grok", "cursor", "opencode"];
// These log in from their own terminal: Facet shows the command instead of running it.
const TERMINAL_LOGIN = ["claude", "cursor", "opencode"];
const agentStatus = {}; // agent -> { installed, logged_in, install_cmd, login_hint }
// The single login in flight, or the last one's outcome until it is replaced or fades.
let loginRun = null; // { agent, running, failed, msg, lines }
let authFlagged = null; // agent whose chat just failed on auth: needs a login even if a file exists

const activeAgent = () => convAgent ?? currentAgent();
const loggingIn = () => loginRun?.running === true;

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label, onClick, { cls = "", tip = "", disabled = false } = {}) {
  const b = el("button", `btn ${cls}`.trim(), label);
  b.type = "button";
  if (tip) b.dataset.tip = tip;
  if (disabled) b.setAttribute("aria-disabled", "true");
  b.addEventListener("click", () => {
    if (!disabled) onClick(b);
  });
  return b;
}

// Confirmation is the button's own label for a moment; renderAll puts the real one back.
async function copyToButton(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = t.common.copied;
  } catch {
    btn.textContent = t.agents.copyFailed;
  }
  setTimeout(renderAll, 1500);
}

// ---------- Status
// `force` skips the 10-minute cache of the Antigravity login probe.
async function refreshStatus(force) {
  const before = JSON.stringify(agentStatus);
  await Promise.all(AGENT_IDS.map(async (a) => {
    try {
      agentStatus[a] = await invoke("agent_status", { agent: a, force: force === true });
    } catch { /* keep the last known status */ }
  }));
  // Rebuilding the controls would drop keyboard focus; only do it when something changed.
  if (JSON.stringify(agentStatus) !== before) renderAll();
}

function stateOf(agent) {
  const s = agentStatus[agent];
  if (!s) return "wait";
  if (!s.installed) return "missing";
  return !s.logged_in || authFlagged === agent ? "login" : "ok";
}

// ---------- Login
async function startLogin(agent, device = false, account = null) {
  if (loggingIn()) return;
  loginRun = {
    agent,
    running: true,
    failed: false,
    msg: device ? t.agents.makingCode : t.agents.openingBrowser,
    lines: [],
  };
  renderAll();
  try {
    await invoke("agent_login", { agent, device, account });
  } catch (e) {
    loginRun = { agent, running: false, failed: true, msg: String(e), lines: [] };
    renderAll();
  }
}

function cancelLogin() {
  invoke("agent_login_cancel");
  loginRun = null;
  renderAll();
}

listen("login", ({ payload: { agent, state, text } }) => {
  if (loginRun?.agent !== agent || !loginRun.running) return; // late event of a cancelled login
  if (state === "output") {
    loginRun.lines = [...loginRun.lines, text].slice(-6);
    loginRun.msg = t.agents.followSteps;
    renderLogin();
  } else if (state === "done") {
    if (authFlagged === agent) authFlagged = null;
    const run = { agent, running: false, failed: false, msg: t.agents.connectedDot, lines: [] };
    loginRun = run;
    refreshStatus().then(renderAll);
    document.dispatchEvent(new Event("facet:accounts")); // the account that just logged in shows Conectado
    setTimeout(() => {
      if (loginRun === run) {
        loginRun = null;
        renderAll();
      }
    }, 3000);
  } else if (state === "error") {
    loginRun = { agent, running: false, failed: true, msg: text || t.agents.loginUnfinished, lines: [] };
    renderAll();
  }
});

// ---------- Rendering
function makeLoginBox() {
  const box = el("div", "login-box");
  const msg = el("p", "login-msg");
  const code = el("div", "login-code");
  const pre = el("pre");
  const copy = button(t.common.copy, () => copyToButton(loginRun.lines.join("\n"), copy), { cls: "sm" });
  code.append(pre, copy);
  box.append(msg, code);
  box.update = (agent) => {
    const run = loginRun?.agent === agent ? loginRun : null;
    box.hidden = !run;
    if (!run) return;
    box.classList.toggle("failed", run.failed);
    msg.textContent = run.msg;
    pre.textContent = run.lines.join("\n");
    code.hidden = run.lines.length === 0;
  };
  return box;
}

const rows = {};
for (const a of AGENT_IDS) {
  const row = el("div", "agent-row");
  const head = el("div", "agent-head");
  const logo = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  logo.setAttribute("class", "glyph logo");
  logo.innerHTML = `<use href="#g-${a}"/>`;
  const pill = el("span", "pill");
  const actions = el("div", "agent-actions");
  head.append(logo, el("span", "agent-name", AGENT_NAMES[a]), pill, el("span", "grow"), actions);
  if (a === "gemini") head.querySelector(".agent-name").dataset.tip = t.agents.viaAntigravity;
  const hint = el("p", "agent-hint");
  const box = makeLoginBox();
  const pref = el("label", "agent-model");
  const prefSelect = el("select");
  prefSelect.setAttribute("aria-label", t.agents.defaultModelOf({ agent: AGENT_NAMES[a] }));
  prefSelect.addEventListener("change", () => {
    store.set(`facet.model.${a}`, prefSelect.value);
    models[a].name = null;
    renderModel();
  });
  pref.append(el("span", "", t.common.defaultModel), prefSelect);
  row.append(head, hint, box, pref);
  $("#agent-rows").append(row);
  rows[a] = { pill, actions, hint, box, pref: prefSelect };
}

const PILLS = {
  ok: [t.agents.connected, "ok"],
  login: [t.agents.needsLogin, "warn"],
  missing: [t.agents.notInstalled, "off"],
  wait: [t.agents.checking, "wait"],
};

// Claude logs in from its own terminal UI (`/login`); the others have a command Facet can run.
function actionsFor(agent) {
  const s = agentStatus[agent];
  if (!s) return [];
  if (loginRun?.agent === agent && loginRun.running) return [button(t.common.cancel, cancelLogin)];
  const out = [];
  const busy = loggingIn();
  const state = stateOf(agent);
  if (state === "missing") {
    out.push(button(t.common.copyCommand, (b) => copyToButton(s.install_cmd, b), { tip: s.install_cmd }));
  } else if (state === "login") {
    if (TERMINAL_LOGIN.includes(agent)) {
      out.push(button(t.common.copyCommand, (b) => copyToButton(s.login_hint, b), { tip: agent === "claude" ? t.common.runInTerminalLogin : t.common.runInTerminal }));
    } else {
      out.push(button(t.common.signIn, () => startLogin(agent), { cls: "primary", disabled: busy }));
      if (agent === "grok") {
        out.push(button(t.agents.useCode, () => startLogin(agent, true), { cls: "link", disabled: busy }));
      }
    }
  }
  out.push(button(t.agents.checkAgain, () => refreshStatus(true), { cls: "link" }));
  return out;
}

function hintFor(agent) {
  const s = agentStatus[agent];
  const state = stateOf(agent);
  if (state === "missing") return [t.agents.installWith, s.install_cmd];
  if (state === "login" && agent === "claude") return [t.agents.run, s.login_hint, t.agents.inTerminalLogin];
  if (state === "login" && TERMINAL_LOGIN.includes(agent)) return [t.agents.run, s.login_hint, t.agents.inTerminal];
  return null;
}

// ACP agents only know their models after a session; the last list is cached for this.
function modelChoices(agent) {
  let opts = models[agent].options;
  if (!opts.length) {
    try { opts = JSON.parse(store.get(`facet.modelopts.${agent}`) ?? "[]"); } catch { opts = []; }
  }
  return [{ value: "", name: t.common.default }, ...opts.filter((o) => o.value !== "")];
}

function renderModelPref(agent) {
  const sel = rows[agent].pref;
  const choices = modelChoices(agent);
  const sig = JSON.stringify(choices);
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.replaceChildren(...choices.map((o) => {
      const opt = el("option", "", o.name);
      opt.value = o.value;
      return opt;
    }));
  }
  sel.value = choices.some((o) => o.value === pickedModel(agent)) ? pickedModel(agent) : "";
}

function renderRows() {
  for (const a of AGENT_IDS) {
    const r = rows[a];
    renderModelPref(a);
    const [label, cls] = PILLS[stateOf(a)];
    r.pill.textContent = label;
    r.pill.className = `pill ${cls}`;
    r.actions.replaceChildren(...actionsFor(a));
    const hint = hintFor(a);
    r.hint.hidden = !hint;
    r.hint.replaceChildren();
    if (hint) {
      const [pre, code, post] = hint;
      r.hint.append(pre, el("code", "", code), post ?? "");
    }
    r.box.update(a);
  }
}

// Dots on the agent selector: nothing when connected.
function renderDots() {
  for (const b of seg.querySelectorAll("button")) {
    const state = stateOf(b.dataset.agent);
    b.dataset.status = state === "login" || state === "missing" ? state : "";
  }
}

const setup = $("#setup");
const setupMain = $("#setup-main");
const setupBox = makeLoginBox();
setup.append(setupBox);

setupMain.addEventListener("click", () => {
  const agent = activeAgent();
  const s = agentStatus[agent];
  if (!s) return;
  const act = setupMain.dataset.act;
  if (act === "cancel") cancelLogin();
  else if (act === "install") copyToButton(s.install_cmd, setupMain);
  else if (act === "command") copyToButton(s.login_hint, setupMain);
  else if (act === "login" && !loggingIn()) startLogin(agent);
});

function renderSetup() {
  const agent = activeAgent();
  const state = stateOf(agent);
  const show = state === "login" || state === "missing";
  const s = agentStatus[agent];
  if (show) {
    const name = AGENT_NAMES[agent];
    $("#setup-text").textContent = state === "missing"
      ? t.agents.isNotInstalled({ name })
      : s.logged_in ? t.agents.loginAgain({ name }) : t.agents.notConnected({ name });
    const running = loginRun?.agent === agent && loginRun.running;
    const [act, label, tip] = running
      ? ["cancel", t.common.cancel, ""]
      : state === "missing"
        ? ["install", t.agents.install, s.install_cmd]
        : agent === "claude"
          ? ["command", t.common.copyCommand, t.common.runInTerminalLogin]
          : ["login", t.common.signIn, ""];
    setupMain.dataset.act = act;
    setupMain.textContent = label;
    if (tip) setupMain.dataset.tip = tip;
    else delete setupMain.dataset.tip;
    setupMain.setAttribute("aria-disabled", String(act === "login" && loggingIn()));
    setupBox.update(agent);
  }
  if (setup.hidden === !show) return;
  // The composer moves when the card appears or goes away: animate it like the queue does.
  withFlip(() => {
    setup.hidden = !show;
  });
}

function renderLogin() {
  for (const a of AGENT_IDS) rows[a].box.update(a);
  setupBox.update(activeAgent());
}

function renderAll() {
  renderRows();
  renderDots();
  renderSetup();
}

$("#setup-open").addEventListener("click", openSettings);

// ---------- Settings view
const settings = $("#settings");
const openBtn = $("#open-settings");
const settingsOpen = () => main.classList.contains("settings");

function openSettings() {
  if (settingsOpen()) return;
  setModelMenu(false);
  main.classList.add("settings");
  settings.hidden = false;
  openBtn.setAttribute("aria-expanded", "true");
  tbTitle.textContent = t.common.settings;
  $("#settings-close").focus({ preventScroll: true });
  refreshStatus();
}

function closeSettings() {
  if (!settingsOpen()) return;
  main.classList.remove("settings");
  settings.hidden = true;
  openBtn.setAttribute("aria-expanded", "false");
  tbTitle.textContent = currentTitle();
  openBtn.focus({ preventScroll: true });
}

openBtn.addEventListener("click", () => (settingsOpen() ? closeSettings() : openSettings()));
$("#settings-close").addEventListener("click", closeSettings);
$("#new-chat").addEventListener("click", closeSettings);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && settingsOpen()) closeSettings();
});

// `def` is the state before the user touches the switch.
function bindSwitch(sel, key, apply, def = "on") {
  const sw = $(sel);
  const on = () => (store.get(`facet.${key}`) ?? def) !== "off";
  const sync = () => {
    sw.setAttribute("aria-checked", String(on()));
    apply(on() ? "on" : "off");
  };
  sw.addEventListener("click", () => {
    store.set(`facet.${key}`, on() ? "off" : "on");
    sync();
  });
  // Split panes are separate documents: a flip in another one arrives as a storage event.
  addEventListener("storage", (e) => e.key === `facet.${key}` && sync());
  sync();
}
// A split pane never draws the glyph field: one full-pane canvas per window.
bindSwitch("#sw-glyphs", "glyphs", (v) => (root.dataset.glyphs = window.facetPane ? "off" : v));
bindSwitch("#sw-mascot", "mascot", (v) => (root.dataset.mascot = v));
bindSwitch("#sw-outfits", "outfits", (v) => (root.dataset.outfits = v));
// Read at send time (app.js); the switch only has to persist the choice.
bindSwitch("#sw-compact", "autocompact", () => {});
bindSwitch("#sw-terse", "terse", () => {});
bindSwitch("#sw-rtk", "rtk", () => {});
bindSwitch("#sw-lean", "leanCode", () => {});
bindSwitch("#sw-sub", "subagents", () => {});
bindSwitch("#sw-auto", "autoMode", () => {});
bindSwitch("#sw-idle", "lightenIdle", () => {});
// Off unless asked for: a summary for a chat the user never comes back to is spent for nothing.
bindSwitch("#sw-idle-compact", "idleCompact", () => {}, "off");
// Off unless asked for: it makes every Chat prompt bigger.
bindSwitch("#sw-chat-web", "chatWeb", () => {}, "off");
window.__TAURI__.core.invoke("lean_mcps").then((names) => {
  if (!names.length) return;
  const picked = () => { try { return JSON.parse(store.get("facet.leanCode.mcps") || "[]"); } catch { return []; } };
  for (const n of names) {
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = picked().includes(n);
    cb.addEventListener("change", () => {
      const set = new Set(picked());
      if (cb.checked) set.add(n); else set.delete(n);
      store.set("facet.leanCode.mcps", JSON.stringify([...set]));
    });
    label.append(cb, ` ${n}`);
    $("#lean-mcps").append(label);
  }
  $("#lean-mcps-row").hidden = false;
}).catch(() => {});
// Without the bundled binary there is nothing to switch on: say so instead of pretending.
window.__TAURI__.core.invoke("rtk_available").then((ok) => {
  if (ok) return;
  const sw = $("#sw-rtk");
  sw.disabled = true;
  sw.setAttribute("aria-checked", "false");
  $("#rtk-sub").textContent = t.agents.rtkMissing;
}).catch(() => {});
bindSwitch("#sw-notify", "notify", () => {});

window.__TAURI__.app.getVersion().then((v) => {
  $("#app-version").textContent = `v${v}`;
}).catch(() => {});

// ---------- Wiring
document.addEventListener("facet:agent", renderAll);
document.addEventListener("facet:auth", (e) => {
  authFlagged = e.detail;
  refreshStatus(); // the install state may be what failed, not the login
  renderAll();
});
// The login happens outside the app (browser, terminal): look again when the user comes back.
addEventListener("focus", refreshStatus);
refreshStatus();

// updater.js loads after this file, so its mount waits for the page to finish loading.
window.addEventListener("load", () => window.facetUpdater?.mount($("#about-update")));
