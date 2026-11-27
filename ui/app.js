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

// ---------- Palette
const PALETTES = ["obsidian", "warm", "crystal", "alabaster"];
const menu = $("#appearance-menu");
const appearanceBtn = $("#appearance");

function setPalette(name) {
  if (!PALETTES.includes(name)) name = "obsidian";
  root.dataset.palette = name;
  for (const item of menu.querySelectorAll(".menu-item")) {
    item.setAttribute("aria-pressed", String(item.dataset.palette === name));
  }
  store.set("facet.palette", name);
}

function setMenu(open, { returnFocus = false } = {}) {
  menu.hidden = !open;
  appearanceBtn.setAttribute("aria-expanded", String(open));
  if (returnFocus) appearanceBtn.focus();
}

appearanceBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  setMenu(menu.hidden);
});
menu.addEventListener("click", (e) => {
  const item = e.target.closest(".menu-item");
  if (item) setPalette(item.dataset.palette);
});
document.addEventListener("click", (e) => {
  if (!menu.hidden && !menu.contains(e.target)) setMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  hideTip();
  if (!menu.hidden) setMenu(false, { returnFocus: true });
  if (!modelMenu.hidden) setModelMenu(false);
});

// ---------- Sidebar
function setCollapsed(collapsed) {
  app.classList.toggle("collapsed", collapsed);
  // Hidden sidebar must not keep keyboard focus targets.
  $("#sidebar").inert = collapsed;
  store.set("facet.sidebar", collapsed ? "closed" : "open");
}
$("#collapse").addEventListener("click", () => setCollapsed(true));
$("#expand").addEventListener("click", () => setCollapsed(false));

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
composer.addEventListener("pointermove", (e) => {
  const r = composer.getBoundingClientRect();
  composer.style.setProperty("--rim-x", `${e.clientX - r.left}px`);
  composer.style.setProperty("--rim-y", `${e.clientY - r.top}px`);
  mascot.activity();
});
composer.addEventListener("pointerleave", () => {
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
const AGENT_NAMES = { claude: "Claude", codex: "Codex", gemini: "Gemini" };

function placeThumb() {
  const active = seg.querySelector('[aria-checked="true"]');
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.translate = `${active.offsetLeft}px 0`;
}

function setAgent(name) {
  for (const b of seg.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(b.dataset.agent === name));
  }
  draft.placeholder = name === "claude" ? "Pergunte qualquer coisa…" : `Pergunte ao ${AGENT_NAMES[name]}…`;
  placeThumb();
  mascot.setAgent(name);
  store.set("facet.agent", name);
  renderModel();
  renderUsage();
}

seg.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b && !chatting()) setAgent(b.dataset.agent);
});

const currentAgent = () => seg.querySelector('[aria-checked="true"]').dataset.agent;

// ---------- Model picker
// Claude's choices are the `--model` aliases of Claude Code. Gemini and Codex list their own
// models over ACP once a session exists. `name` is what the agent says it is really running.
const models = {
  claude: {
    name: null,
    options: [
      { value: "", name: "Padrão" },
      { value: "opus", name: "Opus" },
      { value: "sonnet", name: "Sonnet" },
      { value: "haiku", name: "Haiku" },
    ],
  },
  codex: { name: null, options: [] },
  gemini: { name: null, options: [] },
};
const modelChip = $("#model-chip");
const modelMenu = $("#model-menu");

const pickedModel = (agent) => store.get(`facet.model.${agent}`) ?? "";

function renderModel() {
  const agent = currentAgent();
  const m = models[agent];
  const picked = pickedModel(agent);
  const option = m.options.find((o) => o.value === picked);
  $("#model-name").textContent = m.name ?? option?.name ?? "Modelo padrão";
  modelChip.querySelector("use").setAttribute("href", `#g-${agent}`);
  const empty = m.options.length === 0;
  modelChip.setAttribute("aria-disabled", String(empty));
  if (empty) modelChip.dataset.tip = `A lista de modelos do ${AGENT_NAMES[agent]} aparece depois da primeira mensagem.`;
  else delete modelChip.dataset.tip;
  for (const old of modelMenu.querySelectorAll(".menu-item")) old.remove();
  modelMenu.append(...m.options.map((o) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "menu-item";
    item.dataset.value = o.value;
    item.setAttribute("aria-pressed", String(o.value === picked));
    item.innerHTML = '<span class="grow"></span><svg class="tick"><use href="#i-check"/></svg>';
    item.prepend(o.name);
    return item;
  }));
}

function setModelMenu(open) {
  modelMenu.hidden = !open;
  modelChip.setAttribute("aria-expanded", String(open));
}

modelChip.addEventListener("click", (e) => {
  e.stopPropagation();
  if (modelChip.getAttribute("aria-disabled") !== "true") setModelMenu(modelMenu.hidden);
});
modelMenu.addEventListener("click", (e) => {
  const item = e.target.closest(".menu-item");
  if (!item) return;
  const agent = currentAgent();
  store.set(`facet.model.${agent}`, item.dataset.value);
  // Until the agent confirms on the next message, show the pick, not the old model.
  models[agent].name = null;
  setModelMenu(false);
  renderModel();
});
document.addEventListener("click", (e) => {
  if (!modelMenu.hidden && !modelMenu.contains(e.target)) setModelMenu(false);
});

// ---------- Plan usage (only what the agent reports; "—" until then)
const usage = {};
const usageEl = $("#usage");
const fmtReset = (secs) => new Date(secs * 1000).toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" });

function renderUsage() {
  const agent = currentAgent();
  const windows = usage[agent];
  const ring = usageEl.querySelector(".ring-fill");
  if (!windows?.length) {
    usageEl.querySelector(".usage-text").textContent = "—";
    ring.style.strokeDashoffset = "100";
    usageEl.className = "usage";
    usageEl.dataset.tip = agent === "claude"
      ? "O uso do plano aparece depois da primeira resposta do Claude."
      : `O ${AGENT_NAMES[agent]} ainda não informa o uso do plano ao Facet.`;
    return;
  }
  const top = windows.reduce((a, b) => (b.used > a.used ? b : a));
  const pct = (w) => `${Math.round(w.used * 100)}%`;
  usageEl.querySelector(".usage-text").textContent = windows.map((w) => `${w.name} ${pct(w)}`).join(" · ");
  ring.style.strokeDashoffset = String(100 - Math.min(100, top.used * 100));
  usageEl.className = `usage${top.used >= 0.9 ? " high" : top.used >= 0.7 ? " warn" : ""}`;
  usageEl.dataset.tip = windows
    .map((w) => `Janela de ${w.name}: ${pct(w)} usado${w.resetsAt ? `, renova ${fmtReset(w.resetsAt)}` : ""}`)
    .join("\n");
}

// ---------- Chat
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const main = $(".main");
const thread = $("#thread");
const sendBtn = $("#send");
let conv = 1; // bumps on every new conversation; events from older ones are ignored
let convAgent = null;
let busy = false;
let stopping = false;
let sending = Promise.resolve();
let reply = null; // the assistant message being streamed: { el, text }
// Messages typed while the agent is still answering wait here and go out when it ends,
// like Claude Code's queue. Arrow up pulls them back into the draft to edit.
const queue = [];
const queueEl = $("#queue");
let renderQueued = false;

const chatting = () => main.classList.contains("chatting");

// Agent output is untrusted. Markdown becomes HTML only through DOMPurify, and without
// forms, inputs, ids or classes: nothing that could submit, navigate, or pass for app UI.
const PURIFY = {
  FORBID_TAGS: ["form", "input", "button", "textarea", "select", "style", "img"],
  FORBID_ATTR: ["style", "id", "class"],
};
const render = (md) => DOMPurify.sanitize(marked.parse(md, { breaks: true }), PURIFY);

function updateSend() {
  const empty = draft.value.trim() === "";
  const stop = busy && empty;
  sendBtn.setAttribute("aria-disabled", String(!busy && empty));
  sendBtn.setAttribute("aria-label", stop ? "Parar" : busy ? "Pôr na fila" : "Enviar");
  sendBtn.querySelector("use").setAttribute("href", stop ? "#i-stop" : "#i-arrow-up");
}

// While busy the button stops the reply, unless there is text: then it queues it.
function setBusy(on) {
  busy = on;
  composer.classList.toggle("busy", on);
  mascot.setReading(on);
  updateSend();
}

// The agent is fixed per conversation: switching mid-chat would talk to a new session
// that never saw the earlier messages.
function setChatting(on) {
  main.classList.toggle("chatting", on);
  seg.setAttribute("aria-disabled", String(on));
  if (on) seg.dataset.tip = "O agente fica fixo na conversa. Abra uma nova conversa para trocar.";
  else delete seg.dataset.tip;
}

const nearBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;

function addMessage(role, text) {
  const el = document.createElement("div");
  el.className = `msg ${role}`;
  if (role === "user") {
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;
    el.append(bubble);
  }
  thread.append(el);
  thread.scrollTop = thread.scrollHeight;
  return el;
}

// Deltas arrive faster than frames; re-render the markdown at most once per frame.
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (!reply) return;
    const stick = nearBottom();
    reply.el.innerHTML = render(reply.text);
    if (stick) thread.scrollTop = thread.scrollHeight;
  });
}

function renderQueue() {
  queueEl.replaceChildren(...queue.map((text) => {
    const item = document.createElement("div");
    item.className = "queued-item";
    item.textContent = text;
    return item;
  }));
  queueEl.hidden = queue.length === 0;
}

// The queue goes back in front of whatever is already in the draft, never over it.
function editQueue() {
  draft.value = [...queue.splice(0), draft.value].filter((t) => t.trim()).join("\n\n");
  renderQueue();
  autosize();
  draft.setSelectionRange(draft.value.length, draft.value.length);
}

function finish(error) {
  if (!reply) return;
  const { el, text } = reply;
  reply = null;
  el.classList.remove("streaming");
  if (text) el.innerHTML = render(text);
  else if (!error) el.remove(); // stopped before any text came
  if (error) {
    const note = document.createElement("div");
    note.className = "msg-error";
    note.textContent = error;
    el.append(note);
  }
  setBusy(false);
  // After a stop or a failure the user decides what happens to the queue; otherwise it goes.
  if (queue.length && (stopping || error)) editQueue();
  else if (queue.length) send(queue.splice(0).join("\n\n"));
  renderQueue();
  stopping = false;
}

async function send(queued) {
  const text = queued ?? draft.value.trim();
  if (!text) return;
  if (busy) {
    queue.push(text);
    renderQueue();
    draft.value = "";
    autosize();
    return;
  }
  const agent = convAgent ?? currentAgent();
  convAgent = agent;
  setChatting(true);
  addMessage("user", text);
  reply = { el: addMessage("assistant", ""), text: "" };
  reply.el.classList.add("streaming");
  if (queued === undefined) {
    draft.value = "";
    autosize();
  }
  setBusy(true);
  const model = pickedModel(agent) || null;
  sending = invoke("send", { conv, agent, text, model }).catch((e) => finish(String(e)));
  await sending;
}

listen("chat", ({ payload }) => {
  if (payload.conv !== conv) return;
  const agent = convAgent ?? currentAgent();
  switch (payload.kind) {
    case "delta":
      if (!reply) return;
      reply.text += payload.text;
      queueRender();
      break;
    case "model":
      models[agent].name = payload.name;
      if (payload.options.length) models[agent].options = payload.options;
      if (agent === currentAgent()) renderModel();
      break;
    case "usage":
      usage[agent] = payload.windows;
      if (agent === currentAgent()) renderUsage();
      break;
    default:
      finish(payload.kind === "error" ? payload.message : null);
  }
});

sendBtn.addEventListener("click", async () => {
  if (busy && draft.value.trim() === "") {
    stopping = true;
    // The stop must reach the agent after the prompt it stops, not before.
    await sending;
    invoke("cancel");
  } else send();
});
draft.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  } else if (e.key === "ArrowUp" && queue.length && draft.selectionStart === 0) {
    e.preventDefault();
    editQueue();
  }
});

// Links must not navigate the app's only window away from the chat.
thread.addEventListener("click", (e) => {
  if (e.target.closest("a")) e.preventDefault();
});

$("#new-chat").addEventListener("click", () => {
  conv++;
  convAgent = null;
  invoke("reset");
  reply = null;
  stopping = false;
  queue.length = 0;
  renderQueue();
  thread.replaceChildren();
  setBusy(false);
  setChatting(false);
  draft.value = "";
  autosize();
  draft.focus();
});

// ---------- Tooltips (mouse and keyboard; aria-disabled controls explain their phase here)
const tip = $("#tip");
let tipTimer = 0;

function hideTip() {
  clearTimeout(tipTimer);
  tip.hidden = true;
}

function showTip(el, delay) {
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    tip.textContent = el.dataset.tip;
    // Measure from the left edge so a long tip isn't wrapped by its previous position.
    tip.style.left = "0px";
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left + r.width / 2 - t.width / 2, innerWidth - t.width - 8));
    const above = r.top - t.height - 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${above > 8 ? above : r.bottom + 8}px`;
  }, delay);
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
setPalette(store.get("facet.palette") ?? "obsidian");
setCollapsed(store.get("facet.sidebar") === "closed");
const savedAgent = store.get("facet.agent");
// Place the thumb once Inter has loaded, or its width is measured with the fallback font.
document.fonts.ready.then(() => {
  setAgent(["claude", "codex", "gemini"].includes(savedAgent) ? savedAgent : "claude");
  // Enable the slide only after the first placement, so it doesn't animate in from 0.
  requestAnimationFrame(() => {
    seg.classList.add("ready");
    document.body.classList.add("ready");
  });
});
addEventListener("resize", placeThumb);
