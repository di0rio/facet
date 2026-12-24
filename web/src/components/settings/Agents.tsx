// Settings > Agents: install and login status, the default model, and each agent's accounts.
// Extra accounts are separate CLI home folders made by Facet (src/accounts.rs); the CLI does its
// own login inside it, so the UI never sees a credential.
import { useEffect, useRef, useState } from "react";
import { AGENT_NAMES, AGENTS, type Agent, BETA } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { focusIfLost } from "../../lib/focus";
import { composing, cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { prefs } from "../../lib/storage";
import { pickAccount } from "../../state/actions";
import {
  cancelLogin,
  loggingIn,
  refreshStatus,
  type Status,
  startLogin,
  stateOf,
  TERMINAL_LOGIN,
  useAgents,
} from "../../state/agents";
import { loadAccounts, normWindows, pickedModel, setPick, type Window } from "../../state/catalog";
import { useCatalog } from "../../state/hooks";
import { layout } from "../../state/panes";
import { CopyButton, LoginBox } from "../home/Setup";
import { Icon } from "../Icon";
import { Select } from "./Controls";

// Only what needs attention gets a label: connected is the normal state.
const PILLS: Record<string, [string, string]> = {
  login: [t.agents.needsLogin, "warn"],
  missing: [t.agents.notInstalled, "off"],
  wait: [t.agents.checking, "wait"],
};

function Actions({ agent, st, onCheck }: { agent: Agent; st: Status | undefined; onCheck: () => void }) {
  const s = useAgents((x) => x);
  const box = useRef<HTMLDivElement>(null);
  const running = s.login?.agent === agent && s.login.running;
  // A login starting or ending swaps these buttons under the focus.
  const was = useRef(running);
  useEffect(() => {
    if (was.current !== running) focusIfLost(() => box.current?.querySelector("button"));
    was.current = running;
  }, [running]);
  if (!st) return <div className="agent-actions" ref={box} />;
  if (running) {
    return (
      <div className="agent-actions" ref={box}>
        <button className="btn" type="button" onClick={cancelLogin}>
          {t.common.cancel}
        </button>
      </div>
    );
  }
  const busy = loggingIn();
  const state = stateOf(s, agent);
  return (
    <div className="agent-actions" ref={box}>
      {/* The command itself, next to its copy button, instead of a sentence about it. */}
      {state === "missing" && <code className="agent-cmd">{st.install_cmd}</code>}
      {state === "login" && TERMINAL_LOGIN.includes(agent) && (
        <>
          <code className="agent-cmd">{st.login_hint}</code>
          {agent === "claude" && <code className="agent-cmd">/login</code>}
        </>
      )}
      {state === "missing" && <CopyButton text={st.install_cmd} label={t.common.copyCommand} tip={st.install_cmd} />}
      {state === "login" && TERMINAL_LOGIN.includes(agent) && (
        <CopyButton
          text={st.login_hint}
          label={t.common.copyCommand}
          tip={agent === "claude" ? t.common.runInTerminalLogin : t.common.runInTerminal}
        />
      )}
      {state === "login" && !TERMINAL_LOGIN.includes(agent) && (
        <>
          <button className="btn primary" type="button" aria-disabled={busy} onClick={() => !busy && startLogin(agent)}>
            {t.common.signIn}
          </button>
          {agent === "grok" && (
            <button
              className="btn link"
              type="button"
              aria-disabled={busy}
              onClick={() => !busy && startLogin(agent, true)}
            >
              {t.agents.useCode}
            </button>
          )}
        </>
      )}
      <button
        className="btn link"
        type="button"
        onClick={() => {
          refreshStatus(true);
          onCheck();
        }}
      >
        {t.agents.checkAgain}
      </button>
    </div>
  );
}

// ACP agents only know their models after a session; the last list is cached for this.
function DefaultModel({ agent }: { agent: Agent }) {
  const opts = useCatalog((s) => s.models[agent]);
  useCatalog((s) => s.picks);
  const list = opts.length ? opts : prefs.json<{ value: string; name: string }[]>(`facet.modelopts.${agent}`, []);
  const choices = [
    { value: "", label: t.common.defaultModel },
    ...list.filter((o) => o.value !== "").map((o) => ({ value: o.value, label: o.name })),
  ];
  const picked = pickedModel(agent);
  return (
    <div className="agent-model" data-tip={t.common.defaultModel}>
      <Select
        value={choices.some((c) => c.value === picked) ? picked : ""}
        choices={choices}
        label={t.agents.defaultModelOf({ agent: AGENT_NAMES[agent] })}
        onChange={(v) => setPick("model", agent, v)}
      />
    </div>
  );
}

// ---------- Accounts
type AcctState = {
  status: Record<string, { installed: boolean; logged_in: boolean }>;
  hint: Record<string, string>;
  usage: Record<string, Window[] | "…" | "none">;
};
const acctKey = (agent: Agent, id: string) => `${agent}:${id}`;
// The hint is "email (plan)"; two accounts with the same email are one login and share one limit.
const hintEmail = (h?: string) => h?.split(" (")[0] || null;

function Accounts({ agent, acct, read }: { agent: Agent; acct: AcctState; read: (id: string) => void }) {
  const list = useCatalog((s) => s.accounts[agent]);
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const busy = useAgents((s) => s.login?.running === true);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const toAdd = () => focusIfLost(() => box.current?.querySelector('[data-act="add"]'));
  const toRow = (id: string, act: "name" | "remove") =>
    focusIfLost(() => box.current?.querySelector(`[data-account="${id}"] [data-act="${act}"]`));

  const create = async () => {
    const label = input.current?.value.trim();
    if (!label) return;
    try {
      const id = await invoke<string>("account_add", { agent, label });
      setAdding(false);
      toAdd();
      await loadAccounts();
      startLogin(agent, false, id); // the login runs inside the new account's folder
    } catch (e) {
      input.current?.setCustomValidity(String(e));
      input.current?.reportValidity();
    }
  };

  return (
    <div className="agent-accounts" ref={box}>
      {list.map((a) => {
        const k = acctKey(agent, a.id);
        const s = acct.status[k];
        // The main account's state, and its sign-in button, are the agent's own line above.
        const pill = a.principal ? null : !s ? PILLS.wait : !s.installed || s.logged_in ? null : PILLS.login;
        const twin = a.principal
          ? null
          : list.find(
              (o) =>
                o.id !== a.id &&
                hintEmail(acct.hint[acctKey(agent, o.id)]) &&
                hintEmail(acct.hint[acctKey(agent, o.id)]) === hintEmail(acct.hint[k]),
            );
        const u = acct.usage[k];
        return (
          <div className="acct-row" key={a.id} data-account={a.id}>
            <div className="acct-head">
              {editing === k ? (
                <input
                  className="acct-input"
                  defaultValue={a.label}
                  maxLength={40}
                  aria-label={t.accounts.name}
                  // biome-ignore lint/a11y/noAutofocus: renaming starts from the user's click
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !composing(e)) e.currentTarget.blur();
                    else if (e.key === "Escape") {
                      e.stopPropagation();
                      e.currentTarget.value = a.label;
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={(e) => {
                    const v = e.currentTarget.value.trim();
                    setEditing(null);
                    toRow(a.id, "name");
                    if (v && v !== a.label) invoke("account_rename", { id: a.id, label: v }).catch(() => {});
                  }}
                />
              ) : a.principal ? (
                <span className="acct-name">{a.label}</span>
              ) : (
                <button
                  className="acct-name"
                  type="button"
                  data-act="name"
                  data-tip={t.accounts.clickRename}
                  onClick={() => setEditing(k)}
                >
                  {a.label}
                </button>
              )}
              {acct.hint[k] && <span className="acct-id">{acct.hint[k]}</span>}
              {a.active && list.length > 1 && (
                <span role="img" aria-label={t.accounts.inUse} data-tip={t.accounts.inUse} className="acct-on">
                  <Icon id="i-check" />
                </span>
              )}
              {pill && <span className={cx("pill", pill[1])}>{pill[0]}</span>}
              <span className="grow" />
              <div className="agent-actions">
                {!a.active && (
                  <button
                    className="btn sm"
                    type="button"
                    onClick={() => pickAccount(layout.getState().focused, agent, a.id)}
                  >
                    {t.accounts.useThis}
                  </button>
                )}
                {s?.installed && !s.logged_in && !a.principal && (
                  <button
                    className="btn sm primary"
                    type="button"
                    aria-disabled={busy}
                    onClick={() => !busy && startLogin(agent, false, a.id)}
                  >
                    {t.common.signIn}
                  </button>
                )}
                {s?.logged_in && u === undefined && agent !== "gemini" && (
                  <button className="btn sm link" type="button" onClick={() => read(a.id)}>
                    {t.accounts.seeUsage}
                  </button>
                )}
                {!a.principal &&
                  (confirm === k ? (
                    <>
                      <span className="acct-ask">{t.accounts.deleteAsk}</span>
                      <button
                        className="btn sm danger"
                        type="button"
                        onClick={() => {
                          setConfirm(null);
                          invoke("account_remove", { id: a.id });
                          toAdd();
                        }}
                      >
                        {t.common.remove}
                      </button>
                      <button
                        className="btn sm link"
                        type="button"
                        // biome-ignore lint/a11y/noAutofocus: the question takes the focus
                        autoFocus
                        onClick={() => {
                          setConfirm(null);
                          toRow(a.id, "remove");
                        }}
                      >
                        {t.common.cancel}
                      </button>
                    </>
                  ) : (
                    <button className="btn sm link" type="button" data-act="remove" onClick={() => setConfirm(k)}>
                      {t.common.remove}
                    </button>
                  ))}
              </div>
            </div>
            {twin && (
              <p className="acct-sub acct-warn" data-tip={t.accounts.sameLoginFix}>
                {t.accounts.sameLogin({ other: twin.principal ? t.accounts.main : twin.label })}{" "}
                <button className="btn sm link" type="button" onClick={() => startLogin(agent, false, a.id)}>
                  {t.accounts.signInAgain}
                </button>
              </p>
            )}
            {Array.isArray(u) && u.length > 0 && (
              <span className="acct-usage">
                <span className="acct-bar">
                  <i style={{ width: `${Math.round(Math.min(1, u[0].used) * 100)}%` }} />
                </span>
                <span>{`${Math.round(u[0].used * 100)}% · ${u[0].name}`}</span>
              </span>
            )}
            {u === "…" && <p className="acct-sub">{t.accounts.checking}</p>}
            {u === "none" && <p className="acct-sub">{t.accounts.unavailable}</p>}
          </div>
        );
      })}
      {adding ? (
        <div className="acct-add">
          <input
            className="acct-input"
            ref={input}
            placeholder={t.accounts.namePlaceholder}
            maxLength={40}
            aria-label={t.accounts.newName}
            // biome-ignore lint/a11y/noAutofocus: the form opens on the user's click
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter" && !composing(e)) create();
              else if (e.key === "Escape") {
                e.stopPropagation();
                setAdding(false);
                toAdd();
              }
            }}
          />
          <button className="btn sm primary" type="button" onClick={create}>
            {t.accounts.create}
          </button>
          <button
            className="btn sm link"
            type="button"
            onClick={() => {
              setAdding(false);
              toAdd();
            }}
          >
            {t.common.cancel}
          </button>
        </div>
      ) : (
        <button className="btn sm link" type="button" data-act="add" onClick={() => setAdding(true)}>
          {t.accounts.add}
        </button>
      )}
    </div>
  );
}

export function AgentRows() {
  const status = useAgents((s) => s.status);
  const states = useAgents((s) => s);
  const accounts = useCatalog((s) => s.accounts);
  const [acct, setAcct] = useState<AcctState>({ status: {}, hint: {}, usage: {} });
  const asking = useRef(new Set<string>());
  const [open, setOpen] = useState<Partial<Record<Agent, boolean>>>({});
  const [versions, setVersions] = useState<Partial<Record<Agent, string | null>>>({});
  // On failure nothing is shown, never a made-up or stale version.
  const readVersions = () =>
    invoke<Partial<Record<Agent, string | null>>>("agent_versions")
      .then((v) => setVersions(v ?? {}))
      .catch(() => setVersions({}));
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per visit; "Check again" asks again
  useEffect(() => {
    readVersions();
  }, []);
  // One that needs a login or an install opens by itself, and stays open once that is done, so its
  // success message is still there to read.
  useEffect(() => {
    const auto = AGENTS.filter((a) => open[a] === undefined && ["login", "missing"].includes(stateOf(states, a)));
    if (auto.length) setOpen((o) => ({ ...o, ...Object.fromEntries(auto.map((a) => [a, true])) }));
  }, [states, open]);

  const refreshAccounts = async () => {
    const next: AcctState = { status: { ...acct.status }, hint: { ...acct.hint }, usage: acct.usage };
    const jobs: Promise<unknown>[] = [];
    for (const agent of AGENTS) {
      for (const a of accounts[agent]) {
        const k = acctKey(agent, a.id);
        jobs.push(
          invoke<{ installed: boolean; logged_in: boolean }>("agent_status", { agent, force: false, account: a.id })
            .then((s) => {
              next.status[k] = s;
            })
            .catch(() => {}),
        );
        // Asked again until it answers: an account made a moment ago is still logging in.
        if (agent === "claude" && !next.hint[k] && !asking.current.has(k)) {
          asking.current.add(k);
          jobs.push(
            invoke<string>("account_hint", { agent, account: a.id })
              .then((h) => {
                next.hint[k] = h;
              })
              .catch(() => {})
              .finally(() => asking.current.delete(k)),
          );
        }
      }
    }
    await Promise.all(jobs);
    // Merged, not replaced: `next` started from the hints of when this run began, and a run that
    // skipped an account still being asked erased the hint another one had just brought.
    setAcct((cur) => ({
      ...cur,
      status: { ...cur.status, ...next.status },
      hint: { ...cur.hint, ...next.hint },
    }));
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh when the lists change
  useEffect(() => {
    refreshStatus();
    refreshAccounts();
    const focus = () => refreshAccounts();
    addEventListener("focus", focus);
    return () => removeEventListener("focus", focus);
  }, [accounts]);

  const read = async (agent: Agent, id: string) => {
    const k = acctKey(agent, id);
    setAcct((c) => ({ ...c, usage: { ...c.usage, [k]: "…" } }));
    let v: Window[] | "none" = "none";
    try {
      const found = await invoke<{ windows?: Window[] } | null>("plan_usage", { agent, account: id });
      if (found?.windows?.length) v = normWindows(found.windows);
    } catch {
      /* none */
    }
    setAcct((c) => ({ ...c, usage: { ...c.usage, [k]: v } }));
  };

  return (
    <>
      {AGENTS.map((a) => {
        const state = stateOf(states, a);
        const pill = PILLS[state];
        // Closed by default: one line per agent. One that needs a login or an install opens by
        // itself, since its row holds what to do next.
        const isOpen = open[a] ?? (state === "login" || state === "missing"); // until the effect above runs
        const body = `agent-body-${a}`;
        return (
          <div className="agent-row" key={a} data-open={isOpen ? "" : undefined}>
            <div className="agent-head">
              <button
                type="button"
                className="agent-toggle"
                aria-expanded={isOpen}
                aria-controls={body}
                onClick={() => setOpen((o) => ({ ...o, [a]: !isOpen }))}
              >
                <Icon id="i-chevron" className="chev" />
                <Icon id={`g-${a}`} className="glyph logo" />
                <span className="agent-name" data-tip={a === "gemini" ? t.agents.viaAntigravity : undefined}>
                  {AGENT_NAMES[a]}
                </span>
                {BETA.includes(a) && (
                  <span className="pill wait" data-tip={t.agents.betaTip}>
                    {t.agents.beta}
                  </span>
                )}
                {pill && <span className={cx("pill", pill[1])}>{pill[0]}</span>}
                {/* Last: it arrives late, and nothing before it may move. */}
                {versions[a] && (
                  <span className="tw:min-w-0 tw:truncate tw:font-mono tw:text-sm tw:text-muted">{versions[a]}</span>
                )}
              </button>
              <DefaultModel agent={a} />
            </div>
            <div className="agent-body" id={body} hidden={!isOpen}>
              <Actions agent={a} st={status[a]} onCheck={readVersions} />
              <LoginBox agent={a} />
              <Accounts agent={a} acct={acct} read={(id) => read(a, id)} />
            </div>
          </div>
        );
      })}
    </>
  );
}
