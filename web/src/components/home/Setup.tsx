// The card above the composer when the chat's agent is missing or logged out, and the login box
// it shares with Settings.
import { type ReactNode, useState } from "react";
import { AGENT_NAMES, type Agent } from "../../lib/agents";
import { copyText, cx } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { cancelLogin, loggingIn, startLogin, stateOf, useAgents } from "../../state/agents";
import { usePane } from "../../state/hooks";
import { paneAgent } from "../../state/panes";
import { ui } from "../../state/ui";

/** A button whose own label confirms a copy for a moment. */
export function CopyButton({
  text,
  label,
  className,
  tip,
}: {
  text: string;
  label: string;
  className?: string;
  tip?: string;
}) {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <button
      className={cx("btn", className)}
      type="button"
      data-tip={tip || undefined}
      onClick={async () => {
        setShown((await copyText(text)) ? t.common.copied : t.agents.copyFailed);
        setTimeout(() => setShown(null), 1500);
      }}
    >
      {shown ?? label}
    </button>
  );
}

export function LoginBox({ agent }: { agent: Agent }) {
  const run = useAgents((s) => (s.login?.agent === agent ? s.login : null));
  if (!run) return <div className="login-box" hidden />;
  return (
    <div className={cx("login-box", run.failed && "failed")}>
      <p className="login-msg">{run.msg}</p>
      <div className="login-code" hidden={run.lines.length === 0}>
        <pre>{run.lines.join("\n")}</pre>
        <CopyButton text={run.lines.join("\n")} label={t.common.copy} className="sm" />
      </div>
    </div>
  );
}

export function SetupCard({ paneKey }: { paneKey: number }) {
  const agent = usePane(paneKey, paneAgent);
  const s = useAgents((x) => x);
  const state = stateOf(s, agent);
  const st = s.status[agent];
  if ((state !== "login" && state !== "missing") || !st)
    return <div className="setup glass" id="setup" hidden role="status" />;
  const name = AGENT_NAMES[agent];
  const running = s.login?.agent === agent && s.login.running;
  const text =
    state === "missing"
      ? t.agents.isNotInstalled({ name })
      : st.logged_in
        ? t.agents.loginAgain({ name })
        : t.agents.notConnected({ name });
  let action: ReactNode;
  if (running) {
    action = (
      <button className="btn primary" type="button" onClick={cancelLogin}>
        {t.common.cancel}
      </button>
    );
  } else if (state === "missing") {
    action = <CopyButton text={st.install_cmd} label={t.agents.install} className="primary" tip={st.install_cmd} />;
  } else if (agent === "claude") {
    action = (
      <CopyButton
        text={st.login_hint}
        label={t.common.copyCommand}
        className="primary"
        tip={t.common.runInTerminalLogin}
      />
    );
  } else {
    action = (
      <button
        className="btn primary"
        type="button"
        aria-disabled={loggingIn()}
        onClick={() => !loggingIn() && startLogin(agent)}
      >
        {t.common.signIn}
      </button>
    );
  }
  return (
    <div className="setup glass" id="setup" role="status">
      <div className="setup-row">
        <span className="setup-text">{text}</span>
        <span className="grow" />
        {action}
        <button
          className="btn"
          type="button"
          onClick={() => ui.setState({ settings: true, botPage: null, settingsAt: "agents" })}
        >
          {m("Open settings")}
        </button>
      </div>
      <LoginBox agent={agent} />
    </div>
  );
}
