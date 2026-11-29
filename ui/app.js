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
  if (menuOpen()) {
    setModelMenu(false);
    modelChip.focus();
  }
});

// ---------- Sidebar
function setCollapsed(collapsed) {
  app.classList.toggle("collapsed", collapsed);
  // Hidden sidebar must not keep keyboard focus targets.
  $("#sidebar").inert = collapsed;
  store.set("facet.sidebar", collapsed ? "closed" : "open");
  const toggle = $("#sidebar-toggle");
  const label = collapsed ? "Abrir barra lateral" : "Recolher barra lateral";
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
  maxBtn.setAttribute("aria-label", maxed ? "Restaurar" : "Maximizar");
}
$("#win-min").addEventListener("click", () => appWindow.minimize());
maxBtn.addEventListener("click", () => appWindow.toggleMaximize());
$("#win-close").addEventListener("click", () => appWindow.close());
appWindow.onResized(syncMaximized);
syncMaximized();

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
const AGENT_NAMES = { claude: "Claude", codex: "Codex", gemini: "Gemini", grok: "Grok" };

function placeThumb() {
  const active = seg.querySelector('[aria-checked="true"]');
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.translate = `${active.offsetLeft}px 0`;
}

function setAgent(name) {
  for (const b of seg.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(b.dataset.agent === name));
    b.tabIndex = b.dataset.agent === name ? 0 : -1; // roving: arrows move inside the group
  }
  draft.placeholder = name === "claude" ? "Pergunte qualquer coisa…" : `Pergunte ao ${AGENT_NAMES[name]}…`;
  root.dataset.agent = name;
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
  grok: { name: null, options: [] },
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
  // Rebuilding items while the menu fades out would visibly change them mid-exit: only the
  // pressed mark updates in place, and a new list waits for the close transition.
  const sig = agent + JSON.stringify(m.options);
  if (sig !== menuSig) {
    menuSig = sig;
    if (getComputedStyle(modelMenu).visibility === "visible") menuStale = true;
    else buildMenuItems();
  }
  for (const item of modelMenu.querySelectorAll(".menu-item")) item.setAttribute("aria-pressed", String(item.dataset.value === picked));
}

let menuSig = "";
let menuStale = false;
function buildMenuItems() {
  menuStale = false;
  const agent = currentAgent();
  const picked = pickedModel(agent);
  for (const old of modelMenu.querySelectorAll(".menu-item")) old.remove();
  modelMenu.append(...models[agent].options.map((o) => {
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
modelMenu.addEventListener("transitionend", (e) => {
  if (e.target === modelMenu && e.propertyName === "visibility" && menuStale && !menuOpen()) buildMenuItems();
});

const menuOpen = () => modelMenu.hasAttribute("data-open");

function setModelMenu(open) {
  if (open) {
    if (menuStale) buildMenuItems();
    // Grow from the chip, not from a fixed corner. offset* ignore the menu's closed scale (.96),
    // which would skew getBoundingClientRect; both share .model-wrap as offsetParent.
    modelMenu.style.transformOrigin = `${modelChip.offsetLeft + modelChip.offsetWidth / 2 - modelMenu.offsetLeft}px 100%`;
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
  store.set(`facet.model.${agent}`, item.dataset.value);
  // Until the agent confirms on the next message, show the pick, not the old model.
  models[agent].name = null;
  setModelMenu(false);
  renderModel();
});
document.addEventListener("click", (e) => {
  if (menuOpen() && !modelMenu.contains(e.target)) setModelMenu(false);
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
    usageEl.setAttribute("aria-label", "Uso do plano: sem dados");
    usageEl.dataset.tip = agent === "claude"
      ? "O uso do plano aparece depois da primeira resposta do Claude."
      : `O ${AGENT_NAMES[agent]} ainda não informa o uso do plano ao Facet.`;
    return;
  }
  const top = windows.reduce((a, b) => (b.used > a.used ? b : a));
  const pct = (w) => `${Math.round(w.used * 100)}%`;
  usageEl.querySelector(".usage-text").textContent = windows.map((w) => `${w.name} ${pct(w)}`).join(" · ");
  ring.style.strokeDashoffset = String(100 - Math.min(100, top.used * 100));
  usageEl.setAttribute("aria-label", `Uso do plano: ${windows.map((w) => `${w.name} ${pct(w)}`).join(", ")}`);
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

// ---------- Attachments: { name, mime, size, data (base64), kind }. They only live until the
// message is sent; the agent gets them as content blocks (see src/attach.rs).
const MB = 1024 * 1024;
const MAX_FILES = 10;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const TEXT_EXT = new Set(["txt", "md", "json", "csv", "tsv", "log", "xml", "yaml", "yml", "toml", "ini", "html", "css",
  "js", "mjs", "ts", "tsx", "jsx", "py", "rs", "go", "java", "c", "h", "cpp", "hpp", "cs", "rb", "php", "sh", "sql", "swift", "kt"]);
const attached = [];
const chipsEl = $("#chips");
const attachErr = $("#attach-error");
const fileInput = $("#file");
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
  if (IMAGE_TYPES.includes(file.type)) return { kind: "image", max: 5 * MB };
  if (file.type === "application/pdf" || ext === "pdf") return { kind: "pdf", max: 10 * MB };
  if (file.type.startsWith("text/") || file.type === "application/json" || TEXT_EXT.has(ext)) return { kind: "text", max: MB };
  return null;
}

// `removable` chips (the tray) have the × button; the ones on a sent bubble do not.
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
      x.setAttribute("aria-label", `Remover ${f.name}`);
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
  chipsEl.replaceChildren(...chipList(attached, true).children);
  chipsEl.hidden = attached.length === 0;
  updateSend();
}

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
    if (attached.length >= MAX_FILES) errors.push(`No máximo ${MAX_FILES} anexos por mensagem.`);
    else if (!c) errors.push(`${file.name}: tipo não aceito. Use imagens (png, jpeg, gif, webp), PDF ou arquivos de texto.`);
    else if (file.size > c.max) errors.push(`${file.name}: passa de ${c.max / MB} MB.`);
    else {
      try {
        const mime = c.kind === "text" ? file.type || "text/plain" : c.kind === "pdf" ? "application/pdf" : file.type;
        attached.push({ name: file.name || "colado", mime, size: file.size, data: await readBase64(file), kind: c.kind });
      } catch {
        errors.push(`${file.name}: não consegui ler o arquivo.`);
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
  FORBID_ATTR: ["style", "id", "class"],
};
const render = (md) => DOMPurify.sanitize(marked.parse(md, { breaks: true }), PURIFY);

// Re-render into `el` by block: unchanged top-level nodes stay put (so a text selection in
// earlier paragraphs survives the stream) and only the changed or new ones are swapped in.
function patch(el, md) {
  const tpl = document.createElement("template");
  tpl.innerHTML = render(md);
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
  sendBtn.setAttribute("aria-disabled", String(!busy && empty && !attached.length));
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
// land in the same FLIP, or the measured jump includes the textarea shrinking.
function setChatting(on, also) {
  withFlip(() => {
    also?.();
    main.classList.toggle("chatting", on);
  });
  seg.setAttribute("aria-disabled", String(on));
  if (on) seg.dataset.tip = "O agente fica fixo na conversa. Abra uma nova conversa para trocar.";
  else delete seg.dataset.tip;
}

const nearBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;

function addMessage(role, text, files = []) {
  const el = document.createElement("div");
  el.className = `msg ${role}`;
  if (role === "user") {
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (files.length) bubble.append(chipList(files, false));
    if (text) bubble.append(text);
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
    patch(reply.el, reply.text);
    if (stick) thread.scrollTop = thread.scrollHeight;
  });
}

const queueHint = document.createElement("div");
queueHint.className = "queue-hint";
queueHint.textContent = "Pressione ↑ para editar a fila";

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

function finish(error) {
  if (!reply) return;
  const { el, text } = reply;
  reply = null;
  thread.setAttribute("aria-busy", "false");
  el.classList.remove("streaming");
  if (text) patch(el, text);
  else if (!error) el.remove(); // stopped before any text came
  if (error) {
    const note = document.createElement("div");
    note.className = "msg-error";
    note.setAttribute("role", "alert");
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
  if (!text && !(queued === undefined && attached.length)) return;
  if (busy) {
    // Only text waits in the queue; files stay in the tray until the reply ends.
    if (!text) return attachError("Espere a resposta terminar para enviar anexos.");
    queue.push(text);
    renderQueue();
    draft.value = "";
    autosize();
    return;
  }
  const agent = convAgent ?? currentAgent();
  convAgent = agent;
  setChatting(true, queued === undefined ? () => {
    draft.value = "";
    autosize();
  } : undefined);
  const files = queued === undefined ? attached.splice(0) : [];
  renderChips();
  addMessage("user", text, files);
  reply = { el: addMessage("assistant", ""), text: "" };
  reply.el.classList.add("streaming");
  // The thread is a live region: while streaming, announce once when done, not every frame.
  thread.setAttribute("aria-busy", "true");
  setBusy(true);
  const model = pickedModel(agent) || null;
  const attachments = files.map(({ name, mime, data }) => ({ name, mime, data_base64: data }));
  sending = invoke("send", { conv, agent, text, model, attachments }).catch((e) => finish(String(e)));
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
      if (payload.kind !== "error") pulseRim();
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

$("#attach").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  addFiles([...fileInput.files]);
  fileInput.value = ""; // so picking the same file again still fires `change`
});
draft.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length) return; // plain text pastes normally
  e.preventDefault();
  addFiles(files);
});
// Native file drops are off in tauri.conf.json (dragDropEnabled), so the page gets them.
composer.addEventListener("dragover", (e) => {
  if (![...e.dataTransfer.types].includes("Files")) return;
  e.preventDefault();
  composer.classList.add("drop");
});
composer.addEventListener("dragleave", (e) => {
  if (!composer.contains(e.relatedTarget)) composer.classList.remove("drop");
});
// A file dropped anywhere else would otherwise make the webview navigate to it.
for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => e.preventDefault());
composer.addEventListener("drop", (e) => {
  e.preventDefault();
  composer.classList.remove("drop");
  addFiles([...e.dataTransfer.files]);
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
  thread.setAttribute("aria-busy", "false");
  stopping = false;
  queue.length = 0;
  attached.length = 0;
  renderChips();
  renderQueue();
  thread.replaceChildren();
  setBusy(false);
  setChatting(false, () => {
    draft.value = "";
    autosize();
  });
  draft.focus();
});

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
setCollapsed(store.get("facet.sidebar") === "closed");
const savedAgent = store.get("facet.agent");
// Place the thumb once Inter has loaded, or its width is measured with the fallback font.
document.fonts.ready.then(() => {
  setAgent(["claude", "codex", "gemini", "grok"].includes(savedAgent) ? savedAgent : "claude");
  // Enable the slide only after the first placement, so it doesn't animate in from 0.
  requestAnimationFrame(() => {
    seg.classList.add("ready");
    document.body.classList.add("ready");
  });
});
// The thumb's spring must not chase a window being resized: place it without the slide, and
// turn the slide back on once the new position has painted (two frames).
let readyGen = 0;
addEventListener("resize", () => {
  const gen = ++readyGen;
  seg.classList.remove("ready");
  placeThumb();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (gen === readyGen) seg.classList.add("ready");
  }));
});
