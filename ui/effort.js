// The effort pill next to the model chip, and its slider: discrete stops (Claude's levels, or the
// thought levels an ACP agent lists), a track that fills as the level goes up. Uses globals from
// app.js (efforts, pickedEffort, renderModel, placeMenu...); app.js calls renderEffort().
"use strict";

const effortWrap = $("#effort-wrap");
const effortChip = $("#effort-chip");
const effortMenu = $("#effort-menu");
const effortTrack = $("#effort-track");
const effortStopsEl = $("#effort-stops");
const effortReset = $("#effort-reset");
const KNOB = 24; // px, keep in sync with .effort-knob: stops run between the knob's centers

const effortOpen = () => effortMenu.hasAttribute("data-open");
const effortOptions = () => efforts[currentAgent()].options;

// Where the slider sits: the pick, else what the agent says it runs (ACP agents list no "default"
// stop), else the first stop (Claude's "Padrão").
function effortIndex(agent) {
  const opts = efforts[agent].options;
  const want = pickedEffort(agent) || efforts[agent].real || "";
  const i = opts.findIndex((o) => o.value === want);
  return i >= 0 ? i : Math.max(0, opts.findIndex((o) => o.value === ""));
}

let stopsSig = "";
function renderEffort() {
  const agent = currentAgent();
  const opts = efforts[agent].options;
  effortWrap.hidden = opts.length === 0;
  if (!opts.length) {
    // An agent with no levels (yet) has no Ultracode either: the purple rim goes.
    root.removeAttribute("data-ultra");
    return setEffortMenu(false);
  }
  const i = effortIndex(agent);
  const label = effortName(opts[i]);
  // On "Padrão" the agent's own level is what really runs, so the pill says that.
  const real = pickedEffort(agent) === "" && efforts[agent].real
    ? effortName(opts.find((o) => o.value === efforts[agent].real) ?? { value: efforts[agent].real, name: efforts[agent].real })
    : null;
  const shown = real ?? label;
  $("#effort-name").textContent = shown;
  effortChip.dataset.tip = t.effort.label({ level: shown });
  $("#effort-value").textContent = real ? `${label} (${real})` : label;
  $("#effort-model-name").textContent = $("#model-name").textContent;
  // A saved level the agent no longer lists already shows as the default: nothing to reset.
  effortReset.hidden = !opts.some((o) => o.value === "") || !opts.some((o) => o.value !== "" && o.value === pickedEffort(agent));
  // Ultracode (Claude's `max`) turns purple: pill, slider and the composer rim.
  const ultra = (real ? efforts[agent].real : opts[i].value) === "max";
  effortChip.classList.toggle("ultra", ultra);
  effortMenu.classList.toggle("ultra", ultra);
  root.toggleAttribute("data-ultra", ultra);
  effortTrack.style.setProperty("--t", String(i / Math.max(1, opts.length - 1)));
  effortTrack.setAttribute("aria-valuemin", "0");
  effortTrack.setAttribute("aria-valuemax", String(opts.length - 1));
  effortTrack.setAttribute("aria-valuenow", String(i));
  effortTrack.setAttribute("aria-valuetext", label);
  const sig = agent + opts.length;
  if (sig !== stopsSig) {
    stopsSig = sig;
    effortStopsEl.replaceChildren(...opts.map((_, k) => {
      const dot = document.createElement("i");
      dot.style.setProperty("--k", String(k / Math.max(1, opts.length - 1)));
      return dot;
    }));
  }
}

function setEffortIndex(i) {
  const agent = currentAgent();
  const o = efforts[agent].options[i];
  if (!o || i === effortIndex(agent)) return;
  store.set(`facet.effort.${agent}`, o.value);
  // Until the agent confirms on the next message, show the pick, not the old one.
  efforts[agent].real = null;
  renderModel();
  if (o.value === "max") ultraEnter();
}

// Only on the user's own pick, never when a saved Ultracode is restored at launch.
let ultraTimer = 0;
function ultraEnter() {
  if (reduceMotion()) return;
  for (const el of [effortMenu, effortChip]) {
    el.classList.remove("ultra-enter");
    void el.offsetWidth; // restart if the previous one is still playing
    el.classList.add("ultra-enter");
  }
  clearTimeout(ultraTimer);
  ultraTimer = setTimeout(() => {
    effortMenu.classList.remove("ultra-enter");
    effortChip.classList.remove("ultra-enter");
  }, 700);
  pulseRim();
}

function setEffortMenu(open) {
  if (open === effortOpen()) return;
  if (open) placeMenu(effortMenu, effortWrap, effortChip, 200);
  effortMenu.toggleAttribute("data-open", open);
  effortChip.setAttribute("aria-expanded", String(open));
  if (open) effortTrack.focus({ preventScroll: true });
}

effortChip.addEventListener("click", (e) => {
  e.stopPropagation();
  setModelMenu(false);
  setEffortMenu(!effortOpen());
});
modelChip.addEventListener("click", () => setEffortMenu(false));
effortReset.addEventListener("click", () => {
  setEffortIndex(effortOptions().findIndex((o) => o.value === ""));
  effortTrack.focus({ preventScroll: true });
});
// The model line under the level opens the model menu, like the reference picker.
$("#effort-model").addEventListener("click", (e) => {
  e.stopPropagation();
  setEffortMenu(false);
  if (modelChip.getAttribute("aria-disabled") !== "true") setModelMenu(true);
});
document.addEventListener("click", (e) => {
  if (effortOpen() && !effortMenu.contains(e.target)) setEffortMenu(false);
});
// Capture phase: the app's own Esc (stop the reply) must not also fire.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !effortOpen()) return;
  e.stopPropagation();
  setEffortMenu(false);
  effortChip.focus();
}, true);

// ---------- The track: click or drag to a stop, arrows to move
const stopAt = (clientX) => {
  const r = effortTrack.getBoundingClientRect();
  const t = Math.min(1, Math.max(0, (clientX - r.left - KNOB / 2) / (r.width - KNOB)));
  return Math.round(t * (effortOptions().length - 1));
};
effortTrack.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  effortTrack.setPointerCapture(e.pointerId);
  effortTrack.classList.add("dragging");
  effortTrack.focus({ preventScroll: true });
  setEffortIndex(stopAt(e.clientX));
});
effortTrack.addEventListener("pointermove", (e) => {
  if (effortTrack.hasPointerCapture(e.pointerId)) setEffortIndex(stopAt(e.clientX));
});
const endDrag = () => effortTrack.classList.remove("dragging");
effortTrack.addEventListener("pointerup", endDrag);
effortTrack.addEventListener("pointercancel", endDrag);
effortTrack.addEventListener("keydown", (e) => {
  const i = effortIndex(currentAgent());
  const last = effortOptions().length - 1;
  const next = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: last }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  setEffortIndex(Math.min(last, Math.max(0, next)));
});
