// While an agent works: Claude Code's spinner (a glyph that blooms back and forth, one word per
// turn, the seconds so far), the reasoning as it streams, and how full the context window is.
// Uses globals from app.js (reply, thread, make, reduceMotion, tokenFmt) and code.js (insertBlock).
"use strict";

const SPIN_GLYPHS = ["·", "✢", "✳", "✶", "✻", "✽"];
const spinner = make("div", "spinner");
spinner.setAttribute("aria-hidden", "true"); // the thread's aria-busy already says it
const spinGlyph = make("span", "spin-glyph");
const spinVerb = make("span", "spin-verb");
const spinMeta = make("span", "spin-meta");
spinner.append(spinGlyph, spinVerb, spinMeta);
let spinTimer = 0;
let spinFrom = 0;
let spinFrame = 0;

function spinStart(from = Date.now()) {
  spinFrom = from;
  spinFrame = 0;
  spinVerb.textContent = `${SPIN_VERBS[Math.floor(Math.random() * SPIN_VERBS.length)]}…`;
  clearInterval(spinTimer);
  spinTick();
  spinTimer = setInterval(spinTick, 120);
}

function spinStop() {
  clearInterval(spinTimer);
  spinTimer = 0;
  spinner.remove();
}

const fmtSecs = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);

function spinTick() {
  if (!reply) return spinStop();
  // A tool row or a new reply bubble moves the end of the turn: the spinner follows it.
  if (reply.el.nextElementSibling !== spinner) reply.el.after(spinner);
  const n = SPIN_GLYPHS.length;
  const k = spinFrame++ % (2 * n - 2);
  spinGlyph.textContent = reduceMotion() ? "✻" : SPIN_GLYPHS[k < n ? k : 2 * n - 2 - k];
  const secs = fmtSecs(Math.floor((Date.now() - spinFrom) / 1000));
  const thinking = reply.think && !reply.think.done;
  spinMeta.textContent = `(${[secs, thinking && t.think.thinking, t.think.escHint].filter(Boolean).join(" · ")})`;
}

// ---------- Reasoning. One block per stretch of thinking: open while it streams, folded into
// "Thought for 12s" once the answer (or a tool) starts. Plain text: it is never sent anywhere.
function thinkDelta(text) {
  if (!reply) return;
  let b = reply.think;
  if (!b || b.done || reply.text) {
    const el = make("details", "think");
    el.open = true;
    const sum = make("summary", "think-sum", t.think.thinking);
    const body = make("div", "think-body");
    el.append(sum, body);
    const stick = nearBottom();
    insertBlock(el);
    b = reply.think = { el, sum, body, text: "", from: Date.now(), done: false };
    if (stick) thread.scrollTop = thread.scrollHeight;
  }
  b.text += text;
  const pinned = b.body.scrollTop + b.body.clientHeight >= b.body.scrollHeight - 8;
  b.body.textContent = b.text.trimStart();
  if (pinned) b.body.scrollTop = b.body.scrollHeight;
  const stick = nearBottom();
  if (stick) thread.scrollTop = thread.scrollHeight;
}

function thinkEnd() {
  const b = reply?.think;
  if (!b || b.done) return;
  b.done = true;
  b.el.open = false;
  b.sum.textContent = t.think.thought({ time: fmtSecs(Math.max(1, Math.round((Date.now() - b.from) / 1000))) });
}

// ---------- Context: what the agent says its window holds after the last turn.
const ctxEl = $("#ctx");
function setContext(c) {
  ctxEl.hidden = !c;
  if (!c) return;
  const pct = Math.min(100, Math.round((c.used / c.size) * 100));
  // A 1M window rounds a whole short chat to 0%, which reads as "nothing".
  ctxEl.querySelector(".usage-text").textContent = pct === 0 && c.used > 0 ? "<1%" : `${pct}%`;
  ctxEl.querySelector(".ring-fill").style.strokeDashoffset = String(100 - pct);
  // The cost of a turn follows the tokens reread, not the share of a 1M window: past
  // LIGHTEN_AT the ring turns amber and offers to restart the agent with the text only.
  const heavy = c.used >= LIGHTEN_AT;
  ctxEl.className = `usage ctx${pct >= 90 ? " high" : pct >= 70 || heavy ? " warn" : ""}${heavy ? " act" : ""}`;
  ctxEl.setAttribute("role", heavy ? "button" : "img");
  let tip = t.think.context({ used: tokenFmt.format(c.used), size: tokenFmt.format(c.size), pct });
  if (heavy) tip += ` · ${t.think.lightenTip}`;
  ctxEl.dataset.tip = tip;
  ctxEl.setAttribute("aria-label", tip);
}

const LIGHTEN_AT = 80_000;
async function lightenContext() {
  if (!ctxEl.classList.contains("act") || !openId) return;
  try {
    const summarized = await invoke("conv_lighten", { id: openId });
    ctxById.delete(openId);
    setContext(null);
    toast(summarized ? t.think.summarized : t.think.lightened);
  } catch (e) {
    toast(String(e));
  }
}
ctxEl.addEventListener("click", lightenContext);
ctxEl.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  e.preventDefault();
  lightenContext();
});
