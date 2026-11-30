// Settings > Agents > Accounts: several logins per agent. Each extra account is a separate CLI
// home folder made by Facet (src/accounts.rs); the CLI does its own login inside it, so this
// file, like the rest, never sees a credential. Uses globals from app.js and agents.js.
"use strict";

const acctStatus = {}; // "agent:id" -> { installed, logged_in }
const acctHint = {}; // "agent:id" -> "email (plano)", only where the CLI says it
const acctUsage = {}; // "agent:id" -> windows read on demand
const acctBlocks = {};
let acctAdding = null; // agent whose "+ Adicionar conta" input is open
let acctConfirm = null; // "agent:id" waiting for the remove confirmation
let acctEditing = null; // "agent:id" whose label is being edited

const acctKey = (agent, id) => `${agent}:${id}`;
const hintAsking = new Set();
// The hint is "email (plan)"; two accounts with the same email are one login and share one limit.
const hintEmail = (k) => acctHint[k]?.split(" (")[0] || null;

async function refreshAccountStatus() {
  const jobs = [];
  for (const agent of AGENT_IDS) {
    for (const a of accountsOf(agent)) {
      const k = acctKey(agent, a.id);
      jobs.push(invoke("agent_status", { agent, force: false, account: a.id })
        .then((s) => (acctStatus[k] = s)).catch(() => {}));
      // Asked again until it answers: an account made a moment ago is still logging in.
      if (agent === "claude" && !acctHint[k] && !hintAsking.has(k)) {
        hintAsking.add(k);
        jobs.push(invoke("account_hint", { agent, account: a.id })
          .then((h) => (acctHint[k] = h)).catch(() => {}).finally(() => hintAsking.delete(k)));
      }
    }
  }
  await Promise.all(jobs);
  renderAccounts();
}

async function readAccountUsage(agent, id) {
  const k = acctKey(agent, id);
  acctUsage[k] = "…";
  renderAccounts();
  try {
    const found = await invoke("plan_usage", { agent, account: id });
    acctUsage[k] = found?.windows?.length ? normWindows(found.windows) : "sem dados";
  } catch {
    acctUsage[k] = "sem dados";
  }
  renderAccounts();
}

function usageBar(windows) {
  const w = windows[0];
  const wrap = el("span", "acct-usage");
  const bar = el("span", "acct-bar");
  const fill = el("i");
  fill.style.width = `${Math.round(Math.min(1, w.used) * 100)}%`;
  bar.append(fill);
  wrap.append(bar, el("span", "", `${Math.round(w.used * 100)}% · ${w.name}`));
  return wrap;
}

function accountRow(agent, a) {
  const k = acctKey(agent, a.id);
  const s = acctStatus[k];
  const row = el("div", "acct-row");
  const head = el("div", "acct-head");

  if (acctEditing === k) {
    const input = el("input", "acct-input");
    input.value = a.label;
    input.maxLength = 40;
    input.setAttribute("aria-label", t.accounts.name);
    const done = (save) => {
      if (acctEditing !== k) return; // blur after Enter
      acctEditing = null;
      if (save && input.value.trim() && input.value.trim() !== a.label) {
        invoke("account_rename", { id: a.id, label: input.value.trim() }).catch(() => {});
      } else renderAccounts();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") done(true);
      else if (e.key === "Escape") {
        e.stopPropagation();
        done(false);
      }
    });
    input.addEventListener("blur", () => done(true));
    head.append(input);
    queueMicrotask(() => input.focus());
  } else {
    const name = el("span", "acct-name", a.label);
    if (!a.principal) {
      const edit = () => {
        acctEditing = k;
        renderAccounts();
      };
      name.tabIndex = 0;
      name.dataset.tip = t.accounts.clickRename;
      name.addEventListener("click", edit);
      name.addEventListener("keydown", (e) => e.key === "Enter" && edit());
    }
    head.append(name);
  }
  if (a.active) head.append(el("span", "pill ok", t.accounts.inUse));
  const [label, cls] = !s ? PILLS.wait : !s.installed ? PILLS.missing : s.logged_in ? PILLS.ok : PILLS.login;
  head.append(el("span", `pill ${cls}`, label), el("span", "grow"));

  const actions = el("div", "agent-actions");
  const busy = loggingIn();
  if (!a.active) actions.append(button(t.accounts.useThis, () => pickAccount(agent, a.id), { cls: "sm" }));
  if (s?.installed && !s.logged_in && !(agent === "claude" && a.principal)) {
    actions.append(button(t.common.signIn, () => startLogin(agent, false, a.id), { cls: "sm primary", disabled: busy }));
  }
  if (s?.logged_in && acctUsage[k] === undefined && agent !== "gemini") {
    actions.append(button(t.accounts.seeUsage, () => readAccountUsage(agent, a.id), { cls: "sm link" }));
  }
  if (!a.principal) {
    if (acctConfirm === k) {
      actions.append(
        el("span", "acct-ask", t.accounts.deleteAsk),
        button(t.common.remove, () => {
          acctConfirm = null;
          invoke("account_remove", { id: a.id });
        }, { cls: "sm danger" }),
        button(t.common.cancel, () => {
          acctConfirm = null;
          renderAccounts();
        }, { cls: "sm link" }),
      );
    } else {
      actions.append(button(t.common.remove, () => {
        acctConfirm = k;
        renderAccounts();
      }, { cls: "sm link" }));
    }
  }
  head.append(actions);
  row.append(head);

  if (acctHint[k]) row.append(el("p", "acct-sub", acctHint[k]));
  const twin = a.principal ? null : accountsOf(agent).find((o) => o.id !== a.id && hintEmail(acctKey(agent, o.id)) && hintEmail(acctKey(agent, o.id)) === hintEmail(k));
  if (twin) {
    const warn = el("p", "acct-sub acct-warn", t.accounts.sameLogin({ other: twin.principal ? t.accounts.main : twin.label }));
    warn.append(" ", button(t.accounts.signInAgain, () => {
      delete acctHint[k];
      startLogin(agent, false, a.id);
    }, { cls: "sm link" }));
    row.append(warn);
  }
  const u = acctUsage[k];
  if (Array.isArray(u)) row.append(usageBar(u));
  else if (u) row.append(el("p", "acct-sub", u === "…" ? t.accounts.checking : t.accounts.unavailable));
  return row;
}

function addForm(agent) {
  const form = el("div", "acct-add");
  const input = el("input", "acct-input");
  input.placeholder = t.accounts.namePlaceholder;
  input.maxLength = 40;
  input.setAttribute("aria-label", t.accounts.newName);
  const cancel = () => {
    acctAdding = null;
    renderAccounts();
  };
  const create = async () => {
    const label = input.value.trim();
    if (!label) return;
    try {
      const id = await invoke("account_add", { agent, label });
      acctAdding = null;
      await loadAccounts();
      startLogin(agent, false, id); // the login runs inside the new account's folder
    } catch (e) {
      input.setCustomValidity(String(e));
      input.reportValidity();
    }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") create();
    else if (e.key === "Escape") {
      e.stopPropagation();
      cancel();
    }
  });
  form.append(input, button(t.accounts.create, create, { cls: "sm primary" }), button(t.common.cancel, cancel, { cls: "sm link" }));
  queueMicrotask(() => input.focus());
  return form;
}

function renderAccounts() {
  for (const agent of AGENT_IDS) {
    const box = acctBlocks[agent];
    if (!box) continue;
    // Typing in the new-account box must survive a refresh of the list.
    if (acctAdding === agent && box.querySelector(".acct-input:focus")) continue;
    const list = accountsOf(agent);
    const kids = [el("div", "acct-title", t.accounts.title), ...list.map((a) => accountRow(agent, a))];
    if (agent === "claude" && list.length > 1) {
      kids.push(el("p", "acct-sub", t.accounts.extraNote));
    }
    kids.push(acctAdding === agent
      ? addForm(agent)
      : button(t.accounts.add, () => {
        acctAdding = agent;
        renderAccounts();
      }, { cls: "sm link" }));
    box.replaceChildren(...kids);
  }
}

AGENT_IDS.forEach((agent, i) => {
  const box = el("div", "agent-accounts");
  $("#agent-rows").children[i].append(box);
  acctBlocks[agent] = box;
});
document.addEventListener("facet:accounts", () => {
  renderAccounts();
  if (settingsOpen()) refreshAccountStatus();
});
openBtn.addEventListener("click", () => setTimeout(() => settingsOpen() && refreshAccountStatus(), 0));
addEventListener("focus", () => settingsOpen() && refreshAccountStatus());
renderAccounts();
