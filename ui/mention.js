// "@" in the message box (Código mode): pick a project file and it is attached when the message
// goes out, like any text attachment. Nothing is sent until the user picks it, so it costs no
// tokens before then. Uses globals from app.js and dock.js (the file list).
"use strict";

const MENTION_MAX = 100 * 1024; // keep in sync with MENTION_MAX in src/workspace.rs
const mentionMenu = $("#mention-menu");
let mentionShown = [];
let mentionActive = 0;
let mentionSeq = 0;

const mentionOpen = () => mentionMenu.hasAttribute("data-open");
function setMentionMenu(open) {
  if (open) placeMenu(mentionMenu, composer, null, 280);
  mentionMenu.toggleAttribute("data-open", open);
  draft.setAttribute("aria-expanded", String(open || skillOpen()));
}

// The "@word" being typed right before the caret, if any.
function mentionQuery() {
  if (codeState.mode !== "code" || !dockDir()) return null;
  const m = /(^|\s)@([^\s@]*)$/.exec(draft.value.slice(0, draft.selectionStart));
  return m ? { text: m[2], start: draft.selectionStart - m[2].length - 1 } : null;
}

function renderMentionMenu() {
  mentionMenu.replaceChildren(...mentionShown.map((p, i) => {
    const item = make("button", "menu-item skill-item");
    item.type = "button";
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(i === mentionActive));
    item.dataset.path = p;
    const slash = p.lastIndexOf("/");
    item.append(make("span", "skill-name", p.slice(slash + 1)));
    if (slash >= 0) item.append(make("span", "skill-desc", p.slice(0, slash)));
    return item;
  }));
  mentionMenu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}

async function updateMentionMenu() {
  const q = mentionQuery();
  if (!q) return setMentionMenu(false);
  const seq = ++mentionSeq;
  const list = await workspaceFiles();
  if (seq !== mentionSeq) return; // a later keystroke owns the menu
  mentionShown = q.text
    ? list.map((p) => [fuzzy(q.text, p), p]).filter((h) => h[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, 30).map((h) => h[1])
    : list.slice(0, 30);
  mentionActive = 0;
  if (!mentionShown.length) return setMentionMenu(false);
  renderMentionMenu();
  setMentionMenu(true);
}

// ---------- Chips: path, estimated tokens (bytes / 4), or a warning when it is too big
async function addMention(path) {
  if (mentions.some((m) => m.path === path)) return;
  let size = 0;
  try { size = await invoke("ws_stat", { dir: dockDir(), path }); } catch (e) { return attachError(`${path}: ${e}`); }
  if (mentions.some((m) => m.path === path)) return;
  mentions.push({ path, size, big: size > MENTION_MAX });
  renderChips();
  draft.focus();
}

function mentionChips() {
  return mentions.map((m, i) => {
    const chip = make("div", `chip file mention${m.big ? " warn" : ""}`);
    const name = make("span", "chip-name", m.path.slice(m.path.lastIndexOf("/") + 1));
    chip.dataset.tip = m.big ? t.mention.tooBig({ path: m.path, kb: MENTION_MAX / 1024 }) : m.path;
    chip.append(make("span", "chip-at", "@"), name);
    chip.append(make("span", "chip-size", m.big ? t.mention.tooBigShort({ size: fmtSize(m.size) }) : `~${tokenFmt.format(Math.ceil(m.size / 4))} tokens`));
    const x = make("button", "chip-x", "×");
    x.type = "button";
    x.setAttribute("aria-label", t.app.removeItem({ name: m.path }));
    x.addEventListener("click", () => {
      mentions.splice(i, 1);
      renderChips();
      draft.focus();
    });
    chip.append(x);
    return chip;
  });
}

// At send time, so the agent gets the file as it is then. Too-big ones were warned about and stay out.
async function readMentions(list) {
  const dir = dockDir();
  return Promise.all(list.filter((m) => !m.big).map(async (m) => ({
    name: m.path, mime: "text/plain", data_base64: await invoke("ws_read", { dir, path: m.path }),
  })));
}

function pickMention(path) {
  const q = mentionQuery();
  if (q) {
    draft.value = draft.value.slice(0, q.start) + draft.value.slice(draft.selectionStart);
    draft.setSelectionRange(q.start, q.start);
    autosize();
  }
  setMentionMenu(false);
  addMention(path);
}

draft.addEventListener("input", updateMentionMenu);
draft.addEventListener("keydown", (e) => {
  if (!mentionOpen()) return;
  const move = (d) => {
    mentionActive = (mentionActive + d + mentionShown.length) % mentionShown.length;
    renderMentionMenu();
  };
  if (e.key === "ArrowDown") move(1);
  else if (e.key === "ArrowUp") move(-1);
  else if ((e.key === "Enter" || e.key === "Tab") && !e.isComposing) pickMention(mentionShown[mentionActive]);
  else if (e.key === "Escape") setMentionMenu(false);
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
  e.stopPropagation();
}, true);
mentionMenu.addEventListener("mousedown", (e) => e.preventDefault()); // the draft keeps focus
mentionMenu.addEventListener("click", (e) => {
  const item = e.target.closest(".skill-item");
  if (item) pickMention(item.dataset.path);
});
draft.addEventListener("blur", () => setMentionMenu(false));
