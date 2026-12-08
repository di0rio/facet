// The two rings in the composer bar: plan usage (with its popover) and how full the context is.
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AGENT_NAMES, type Agent } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { cx, fmtReset, tokenFmt } from "../../lib/format";
import { LOCALE_TAG, t } from "../../lib/i18n";
import { placeMenu } from "../../lib/place";
import { useDismiss } from "../../lib/useDismiss";
import { pickedAccount } from "../../state/actions";
import { forgetUsageFetch, lastUsageFetch, refreshUsage, type Spend } from "../../state/catalog";
import { ctxById, updateEntry } from "../../state/chats";
import { useCatalog, useEntry, usePane } from "../../state/hooks";
import { getPane, paneAgent } from "../../state/panes";
import { toast } from "../../state/ui";

function Ring({ fill }: { fill: number }) {
  return (
    <svg className="ring" viewBox="0 0 20 20" aria-hidden="true">
      <circle className="ring-track" cx="10" cy="10" r="7" />
      <circle
        className="ring-fill"
        cx="10"
        cy="10"
        r="7"
        pathLength="100"
        style={{ strokeDashoffset: String(100 - fill) }}
      />
    </svg>
  );
}

export const fmtSpend = (s: Spend) =>
  t.app.spend({
    tokens: new Intl.NumberFormat(LOCALE_TAG, { notation: "compact", maximumFractionDigits: 1 }).format(s.tokens),
    cost: new Intl.NumberFormat(LOCALE_TAG, { style: "currency", currency: "USD" }).format(s.costUsd),
    days: s.days,
  });

export const NO_USAGE: Record<Agent, string> = {
  claude: t.app.usageClaude,
  codex: t.app.usageCodex,
  gemini: t.app.usageGemini,
  grok: t.app.usageGrok,
  cursor: t.app.usageCursor,
  opencode: t.app.usageOpencode,
};
const WINDOW_LABEL: Record<string, () => string> = { "5h": () => t.app.windowSession, "7d": () => t.app.windowWeek };

/** The picked account's windows for the pane's agent. */
function usePaneUsage(paneKey: number) {
  const agent = usePane(paneKey, paneAgent);
  const pick = usePane(paneKey, (p) => p.accountPick[agent]);
  useCatalog((s) => s.accounts[agent]);
  const account = pick ?? pickedAccount(getPane(paneKey), agent);
  const windows = useCatalog((s) => s.usage[`${agent}:${account}`]);
  const spend = useCatalog((s) => s.spend[agent]);
  const notes = useCatalog((s) => s.notes[agent]);
  return { agent, account, windows, spend, notes };
}

export function UsageRing({ paneKey, composer }: { paneKey: number; composer: RefObject<HTMLDivElement | null> }) {
  const { agent, account, windows, spend, notes } = usePaneUsage(paneKey);
  const ring = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const refs = useRef([ring, pop]).current;
  useDismiss(
    open,
    (byKey) => {
      setOpen(false);
      if (byKey) ring.current?.focus();
    },
    refs,
  );

  // Fresh numbers when the agent changes, at most once per 2 minutes.
  useEffect(() => {
    refreshUsage(agent, account);
  }, [agent, account]);

  useLayoutEffect(() => {
    if (!open || !pop.current || !composer.current) return;
    placeMenu(pop.current, composer.current, ring.current, 420);
    // Fresh numbers when the popover opens, still within the ring's 2-minute throttle.
    if (Date.now() - lastUsageFetch(agent, account) > 3e4) {
      forgetUsageFetch(agent, account);
      refreshUsage(agent, account);
    }
  }, [open, agent, account, composer]);

  const pct = (w: { used: number }) => `${Math.round(w.used * 100)}%`;
  let text = "—";
  let fill = 0;
  let level = "";
  let aria = t.app.planUsageNone;
  let tip = NO_USAGE[agent] ?? t.app.planNoData;
  if (!windows?.length && spend) {
    // No limit to fill, so the ring stays empty and the text is the week's spend.
    text = t.app.spendShort({
      days: spend.days,
      tokens: new Intl.NumberFormat(LOCALE_TAG, { notation: "compact", maximumFractionDigits: 1 }).format(spend.tokens),
    });
    aria = fmtSpend(spend);
    tip = `${fmtSpend(spend)}\n${t.app.usageOpencode}`;
  } else if (windows?.length) {
    const top = windows.reduce((a, b) => (b.used > a.used ? b : a));
    text = windows.map((w) => `${w.name} ${pct(w)}`).join(" · ");
    fill = Math.min(100, top.used * 100);
    aria = t.app.planUsage({ list: windows.map((w) => `${w.name} ${pct(w)}`).join(", ") });
    level = top.used >= 0.9 ? "high" : top.used >= 0.7 ? "warn" : "";
    tip = windows
      .map(
        (w) =>
          t.app.windowUsed({ window: w.name, pct: pct(w) }) +
          (w.resetsAt ? t.app.resets({ when: fmtReset(w.resetsAt) }) : ""),
      )
      .join("\n");
  }

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the ring is a styled toggle, as before */}
      <div
        className={cx("usage", level)}
        id="usage"
        ref={ring}
        tabIndex={0}
        role="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={aria}
        data-tip={tip}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(!open);
          }
        }}
      >
        <Ring fill={fill} />
        <span className="usage-text">{text}</span>
      </div>
      <div
        className="menu glass usage-pop"
        ref={pop}
        role="dialog"
        aria-label={t.app.usageTitle}
        data-open={open ? "" : undefined}
      >
        <div className="menu-label">{t.app.usageOf({ agent: AGENT_NAMES[agent] })}</div>
        {(windows ?? []).map((w) => {
          const p = Math.round(w.used * 100);
          return (
            <div key={w.name} className={cx("upop-row", w.used >= 0.9 && "high")}>
              <span className="upop-name">{WINDOW_LABEL[w.name]?.() ?? w.name}</span>
              <span className="upop-pct">{t.app.pctUsed({ pct: p })}</span>
              <div className="upop-bar">
                <i style={{ width: `${Math.min(100, p)}%` }} />
              </div>
              <span className="upop-reset">
                {t.app.resetsWhen({ when: w.resetsAt ? fmtReset(w.resetsAt) : (w.resetsText ?? "—") })}
              </span>
            </div>
          );
        })}
        {!windows?.length && (
          <p className="upop-empty">{spend ? fmtSpend(spend) : (NO_USAGE[agent] ?? t.app.planNoData)}</p>
        )}
        {notes && (
          <details className="upop-notes">
            <summary>{t.app.usageWhy}</summary>
            <pre>{notes}</pre>
          </details>
        )}
        {agent === "claude" && <p className="upop-foot">{t.app.usagePasses}</p>}
      </div>
    </>
  );
}

// The cost of a turn follows the tokens reread, not the share of a 1M window: past LIGHTEN_AT the
// ring turns amber and offers to restart the agent with the text only.
const LIGHTEN_AT = 80_000;

export function CtxRing({ paneKey }: { paneKey: number }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const c = useEntry(conv, (e) => e?.context ?? null);
  if (!c) return <div className="usage ctx" id="ctx" hidden />;
  const pct = Math.min(100, Math.round((c.used / c.size) * 100));
  const heavy = c.used >= LIGHTEN_AT;
  let tip = t.think.context({ used: tokenFmt.format(c.used), size: tokenFmt.format(c.size), pct });
  if (heavy) tip += ` · ${t.think.lightenTip}`;
  const lighten = async () => {
    const id = getPane(paneKey)?.openId;
    if (!heavy || !id) return;
    try {
      const summarized = await invoke<boolean>("conv_lighten", { id });
      ctxById.delete(id);
      updateEntry(conv, (e) => ({ ...e, context: null }));
      toast(summarized ? t.think.summarized : t.think.lightened);
    } catch (e) {
      toast(String(e));
    }
  };
  const ring = (
    <>
      <Ring fill={pct} />
      {/* A 1M window rounds a whole short chat to 0%, which reads as "nothing". */}
      <span className="usage-text">{pct === 0 && c.used > 0 ? "<1%" : `${pct}%`}</span>
    </>
  );
  const cls = cx("usage ctx", pct >= 90 ? "high" : (pct >= 70 || heavy) && "warn", heavy && "act");
  if (!heavy) {
    return (
      // biome-ignore lint/a11y/noNoninteractiveTabindex: reachable by keyboard for its tooltip
      <div className={cls} id="ctx" tabIndex={0} role="img" data-tip={tip} aria-label={tip}>
        {ring}
      </div>
    );
  }
  return (
    <button className={cls} id="ctx" type="button" data-tip={tip} aria-label={tip} onClick={lighten}>
      {ring}
    </button>
  );
}
