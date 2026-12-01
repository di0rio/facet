// Home screen cards: message activity (from the local history) and plan quota per agent.
// Needs app.js (usage, refreshUsage, fmtReset, AGENT_NAMES) and agents.js (bindSwitch).
"use strict";

bindSwitch("#sw-cards", "homeCards", (v) => (root.dataset.homeCards = v));

// ---------- Activity
const heat = $("#heat");
const actTabs = $("#act-tabs");
const actTotals = $("#act-totals");
let actRange = store.get("facet.activityRange") || "30";
if (!["7", "30", "all"].includes(actRange)) actRange = "30";
let actSeq = 0;

// Local calendar date as YYYY-MM-DD (toISOString would shift it to UTC).
const dayKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDay = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const plural = (n, one, many) => (n === 1 ? one : many)({ n });

// Cell size and gap from .heat in style.css: the grid shows as many weeks as fit the card.
const CELL = 18, GAP = 4;
let lastActivity = null;

function renderActivity(data) {
  lastActivity = data;
  const counts = new Map(data.days.map((d) => [d.date, d.count]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let start = new Date(today);
  if (actRange === "all") {
    // Cap at a year so the grid stays readable; the totals still cover everything.
    const first = data.days.length ? parseDay(data.days[0].date) : today;
    const yearAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 364);
    start = new Date(Math.min(Math.max(first, yearAgo), new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)));
  } else {
    start.setDate(start.getDate() - (Number(actRange) - 1));
  }
  // Days before the range still get a square, so the card is always full; they are dimmed.
  const inRange = new Date(start);
  const fit = Math.max(1, Math.floor((heat.clientWidth + GAP) / (CELL + GAP)));
  const weeks = Math.ceil((start.getDay() + Math.round((today - start) / 864e5) + 1) / 7);
  if (fit > weeks) start.setDate(start.getDate() - (fit - weeks) * 7);
  const max = Math.max(1, ...counts.values());
  const frag = document.createDocumentFragment();
  // Columns are weeks (Sunday on top), so the first day sits at its weekday row.
  const lead = start.getDay();
  for (let i = 0; i < lead; i++) {
    const pad = document.createElement("i");
    pad.dataset.future = "";
    frag.append(pad);
  }
  for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const n = counts.get(dayKey(d)) || 0;
    const cell = document.createElement("i");
    if (d < inRange) cell.dataset.out = "";
    if (n) cell.dataset.l = String(Math.ceil((4 * n) / max));
    cell.dataset.tip = `${d.toLocaleDateString(LOCALE_TAG, { day: "numeric", month: "short" })}: ${plural(n, t.home.message, t.home.messages)}`;
    frag.append(cell);
  }
  heat.replaceChildren(frag);
  actTotals.textContent = `${plural(data.messages, t.home.message, t.home.messages)} · ${plural(data.conversations, t.home.chat, t.home.chats)}${data.tokens ? ` · ${tokenFmt.format(data.tokens)} tokens` : ""}`;
}

// Only the width changes the number of weeks; redrawing changes the height, which must not loop.
let heatWidth = 0;
new ResizeObserver(([e]) => {
  const w = Math.round(e.contentRect.width);
  if (w === heatWidth) return;
  heatWidth = w;
  if (lastActivity) renderActivity(lastActivity);
}).observe(heat);

async function loadActivity() {
  const seq = ++actSeq;
  try {
    const data = await invoke("activity", { range: actRange });
    if (seq === actSeq) renderActivity(data);
  } catch {
    if (seq !== actSeq) return;
    heat.replaceChildren();
    actTotals.textContent = "—";
  }
}

actTabs.addEventListener("click", (e) => {
  const tab = e.target.closest("[data-range]");
  if (!tab) return;
  actRange = tab.dataset.range;
  store.set("facet.activityRange", actRange);
  for (const t of actTabs.children) t.setAttribute("aria-selected", String(t === tab));
  loadActivity();
});
for (const t of actTabs.children) t.setAttribute("aria-selected", String(t.dataset.range === actRange));

// ---------- Quota
const quotaEl = $("#quota");
const quotaCard = $("#quota-card");
const quotaToggle = $("#quota-toggle");
let quotaWide = store.get("facet.quotaWide") === "1";
// Below this width the card has no room to expand (style.css hides the toggle there too).
// Room to expand is the pane's own width (pane 0 of a split is this page, not the window).
let roomWide = main.clientWidth > 900;
new ResizeObserver(() => {
  const wide = main.clientWidth > 900;
  if (wide !== roomWide) { roomWide = wide; renderQuota(); }
}).observe(main);

function setQuotaWide(wide) {
  quotaWide = wide;
  store.set("facet.quotaWide", wide ? "1" : "0");
  quotaCard.toggleAttribute("data-wide", wide);
  quotaToggle.setAttribute("aria-expanded", String(wide));
  const label = wide ? t.common.collapse : t.common.expand;
  quotaToggle.setAttribute("aria-label", t.home.usageToggle({ action: label }));
  quotaToggle.dataset.tip = label;
  renderQuota();
}
quotaToggle.addEventListener("click", () => setQuotaWide(!quotaWide));

function renderQuota() {
  const wide = quotaWide && roomWide;
  const rows = [];
  const empty = []; // agents with nothing to show share one line instead of a "—" each
  for (const agent of Object.keys(AGENT_NAMES)) {
    const row = document.createElement("div");
    row.className = "q-row";
    const head = document.createElement("div");
    head.className = "q-agent";
    head.innerHTML = `<svg class="glyph"><use href="#g-${agent}"/></svg>`;
    head.append(AGENT_NAMES[agent]);
    row.append(head);
    const windows = usage[agent];
    // The narrow column lists only agents with data; expanding shows the rest as "—".
    if (!wide && !windows?.length && !spend[agent]) continue;
    if (!windows?.length && spend[agent]) {
      const line = document.createElement("div");
      line.className = "q-spend";
      line.textContent = fmtSpend(spend[agent]);
      row.append(line);
      rows.push(row);
      continue;
    }
    if (!windows?.length) {
      empty.push(agent);
      continue;
    }
    // Narrow column: only the tightest window, which is the one that can block the agent.
    const shown = wide || !windows?.length ? windows || [] : [windows.reduce((a, b) => (b.used > a.used ? b : a))];
    for (const w of shown) {
      const pct = Math.round(w.used * 100);
      const win = document.createElement("div");
      win.className = `q-win${w.used >= 0.9 ? " high" : w.used >= 0.7 ? " warn" : ""}`;
      win.dataset.tip = t.home.used({ window: w.name, pct }) + (w.resetsAt ? t.app.resets({ when: fmtReset(w.resetsAt) }) : w.resetsText ? t.app.resets({ when: w.resetsText }) : "");
      const label = document.createElement("span");
      label.textContent = w.name;
      const bar = document.createElement("span");
      bar.className = "q-bar";
      const fill = document.createElement("b");
      fill.style.width = `${Math.min(100, pct)}%`;
      bar.append(fill);
      const num = document.createElement("span");
      num.textContent = `${pct}%`;
      win.append(label, bar, num);
      row.append(win);
    }
    rows.push(row);
  }
  if (empty.length && wide) {
    const line = document.createElement("div");
    line.className = "q-empty";
    line.innerHTML = empty.map((a) => `<svg class="glyph" aria-hidden="true"><use href="#g-${a}"/></svg>`).join("");
    line.append(t.home.noData);
    line.dataset.tip = empty.map((a) => AGENT_NAMES[a]).join(", ");
    rows.push(line);
  }
  if (!rows.length) {
    const none = document.createElement("div");
    none.className = "q-row";
    none.textContent = "—";
    rows.push(none);
  }
  quotaEl.replaceChildren(...rows);
}

document.addEventListener("facet:usage", renderQuota);
setQuotaWide(quotaWide);
// Claude only reports its windows during a turn, so it stays "—" until the first reply.
// Each read can start a CLI process, so the first ones are spread out after launch.
Object.keys(AGENT_NAMES).forEach((agent, i) => setTimeout(() => refreshUsage(agent), 4000 + i * 4000));

// ---------- Refresh whenever the home view comes back (new chat) or history changes
window.__TAURI__.event.listen("conversations", loadActivity);
document.addEventListener("click", (e) => {
  if (e.target.closest("#new-chat")) loadActivity();
});
loadActivity();
