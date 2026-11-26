// Facet UI behavior. Phase 0: no agent connection yet, so send and attach stay disabled.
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
}
draft.addEventListener("input", autosize);

// The whole card is the input target, not just the text lines.
composer.addEventListener("mousedown", (e) => {
  if (e.target.closest("button")) return;
  if (e.target !== draft) {
    e.preventDefault();
    draft.focus();
  }
});

$("#new-chat").addEventListener("click", () => {
  draft.value = "";
  autosize();
  draft.focus();
});

// ---------- Agent switch
const seg = $("#agents");
const thumb = seg.querySelector(".seg-thumb");

function placeThumb() {
  const active = seg.querySelector('[aria-checked="true"]');
  thumb.style.width = `${active.offsetWidth}px`;
  thumb.style.translate = `${active.offsetLeft}px 0`;
}

function setAgent(name) {
  for (const b of seg.querySelectorAll("button")) {
    b.setAttribute("aria-checked", String(b.dataset.agent === name));
  }
  draft.placeholder = name === "claude"
    ? "Pergunte qualquer coisa…"
    : `Pergunte ao ${seg.querySelector(`[data-agent="${name}"]`).textContent}…`;
  placeThumb();
  store.set("facet.agent", name);
}

seg.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) setAgent(b.dataset.agent);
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
