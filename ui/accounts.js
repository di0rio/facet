// Settings > Agentes > Contas: several logins per agent. Each extra account is a separate CLI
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

async function refreshAccountStatus() {
  const jobs = [];
  for (const agent of AGENT_IDS) {
    for (const a of accountsOf(agent)) {
      const k = acctKey(agent, a.id);
      jobs.push(invoke("agent_status", { agent, force: false, account: a.id })
        .then((s) => (acctStatus[k] = s)).catch(() => {}));
      if (agent === "claude" && !(k in acctHint)) {
        acctHint[k] = null;
        jobs.push(invoke("account_hint", { agent, account: a.id }).then((h) => (acctHint[k] = h)).catch(() => {}));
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
    input.setAttribute("aria-label", "Nome da conta");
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
      name.dataset.tip = "Clique para renomear";
      name.addEventListener("click", edit);
      name.addEventListener("keydown", (e) => e.key === "Enter" && edit());
    }
    head.append(name);
  }
  if (a.active) head.append(el("span", "pill ok", "Em uso"));
  const [label, cls] = !s ? PILLS.wait : !s.installed ? PILLS.missing : s.logged_in ? PILLS.ok : PILLS.login;
  head.append(el("span", `pill ${cls}`, label), el("span", "grow"));

  const actions = el("div", "agent-actions");
  const busy = loggingIn();
  if (!a.active) actions.append(button("Usar esta", () => pickAccount(agent, a.id), { cls: "sm" }));
  if (s?.installed && !s.logged_in && !(agent === "claude" && a.principal)) {
    actions.append(button("Entrar", () => startLogin(agent, false, a.id), { cls: "sm primary", disabled: busy }));
  }
  if (s?.logged_in && acctUsage[k] === undefined && agent !== "gemini") {
    actions.append(button("Ver uso", () => readAccountUsage(agent, a.id), { cls: "sm link" }));
  }
  if (!a.principal) {
    if (acctConfirm === k) {
      actions.append(
        el("span", "acct-ask", "Apagar a pasta desta conta?"),
        button("Remover", () => {
          acctConfirm = null;
          invoke("account_remove", { id: a.id });
        }, { cls: "sm danger" }),
        button("Cancelar", () => {
          acctConfirm = null;
          renderAccounts();
        }, { cls: "sm link" }),
      );
    } else {
      actions.append(button("Remover", () => {
        acctConfirm = k;
        renderAccounts();
      }, { cls: "sm link" }));
    }
  }
  head.append(actions);
  row.append(head);

  if (acctHint[k]) row.append(el("p", "acct-sub", acctHint[k]));
  const u = acctUsage[k];
  if (Array.isArray(u)) row.append(usageBar(u));
  else if (u) row.append(el("p", "acct-sub", u === "…" ? "Consultando o uso…" : "O uso não está disponível."));
  return row;
}

function addForm(agent) {
  const form = el("div", "acct-add");
  const input = el("input", "acct-input");
  input.placeholder = "Nome da conta (ex.: Trabalho)";
  input.maxLength = 40;
  input.setAttribute("aria-label", "Nome da nova conta");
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
  form.append(input, button("Criar e entrar", create, { cls: "sm primary" }), button("Cancelar", cancel, { cls: "sm link" }));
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
    const kids = [el("div", "acct-title", "Contas"), ...list.map((a) => accountRow(agent, a))];
    if (agent === "claude" && list.length > 1) {
      kids.push(el("p", "acct-sub", "No modo Código, uma conta extra não vê as skills e configurações de ~/.claude."));
    }
    kids.push(acctAdding === agent
      ? addForm(agent)
      : button("+ Adicionar conta", () => {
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
