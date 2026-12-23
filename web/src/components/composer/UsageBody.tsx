// What a plan has left: one line and one bar per limit, as in Claude Code, and what weighed on it.
import { useState } from "react";
import { invoke } from "../../lib/api";
import { cx, fmtReset } from "../../lib/format";
import { LOCALE_TAG, m, t } from "../../lib/i18n";
import { elapsed, tipText } from "../../lib/usage";
import type { Habits, PlanDetails, Window } from "../../state/catalog";
import { Icon } from "../Icon";

const WINDOW_LABEL: Record<string, string> = { "5h": t.app.windowSession, "7d": t.app.windowWeek };

function Row(props: { name: string; note?: string; value: string; used: number; passed?: number }) {
  return (
    <div className={cx("upop-row", props.used >= 0.9 && "high")}>
      <span className="upop-name">{props.name}</span>
      {props.note && <span className="upop-reset">{props.note}</span>}
      <span className="upop-pct">{props.value}</span>
      <div className="upop-bar">
        <i style={{ width: `${Math.min(100, props.used * 100)}%` }} />
        {/* How much of the window has gone by: a fill past the mark runs out before the reset. */}
        {props.passed !== undefined && <b style={{ left: `${props.passed * 100}%` }} />}
      </div>
    </div>
  );
}

export function UsageRows({ windows, details }: { windows: Window[]; details?: PlanDetails }) {
  const row = (w: Window, name: string, span = w.name) => {
    const when = w.resetsAt ? fmtReset(w.resetsAt) : w.resetsText;
    return (
      <Row
        key={name}
        name={name}
        note={when && t.app.resetsWhen({ when })}
        value={`${Math.round(w.used * 100)}%`}
        used={w.used}
        passed={elapsed({ ...w, name: span })}
      />
    );
  };
  const c = details?.credits;
  const money = (n: number) =>
    new Intl.NumberFormat(LOCALE_TAG, { style: "currency", currency: c?.currency ?? "USD" }).format(n);
  return (
    <>
      {windows.map((w) => row(w, WINDOW_LABEL[w.name] ?? w.name))}
      {details?.models.map((w) => row(w, t.app.windowModel({ model: w.name }), "7d"))}
      {c && (
        <Row
          name={m("Usage credits")}
          value={c.limit === null ? money(c.used) : t.app.spentOf({ used: money(c.used), limit: money(c.limit) })}
          used={c.limit ? c.used / c.limit : 0}
        />
      )}
    </>
  );
}

/** "Plan usage · Pro", and the way to what only claude.ai has: offers, a reset, buying credits. */
export function UsageHead({ details }: { details?: PlanDetails }) {
  const plan = details?.plan;
  return (
    <div className="upop-head">
      <span>
        {t.app.usageTitle}
        {plan && ` · ${plan[0].toUpperCase()}${plan.slice(1)}`}
      </span>
      {details && (
        <button
          className="btn link sm"
          type="button"
          aria-label={m("See all on claude.ai")}
          onClick={() => invoke("open_url", { url: "https://claude.ai/settings/usage" }).catch(() => {})}
        >
          {m("See all")}
          <Icon id="i-external" />
        </button>
      )}
    </div>
  );
}

function HabitList({ h, hidden }: { h: Habits; hidden: boolean }) {
  const top = (
    [
      [m("Subagents"), h.agents],
      ["Skills", h.skills],
      ["Plugins", h.plugins],
      ["MCP", h.mcps],
    ] as const
  ).filter(([, list]) => list.length);
  return (
    <div className="upop-habits" inert={hidden}>
      {h.tips.map((tip) => (
        <div key={tip.title} className="upop-tip">
          <span className="upop-pct">{Math.round(tip.pct)}%</span>
          <span>
            {tipText(tip.title)}
            {tip.detail && <small>{tipText(tip.detail)}</small>}
          </span>
        </div>
      ))}
      {top.map(([name, list]) => (
        <p key={name}>
          {name}: {list.map((s) => `${s.name} ${Math.round(s.pct)}%`).join(", ")}
        </p>
      ))}
      <p data-tip={m("Approximate. The shares overlap.")}>
        {t.app.usageFrom({ requests: h.requests.toLocaleString(LOCALE_TAG), sessions: h.sessions })}
      </p>
    </div>
  );
}

export function UsageHabits({ details }: { details: PlanDetails }) {
  const [span, setSpan] = useState<"day" | "week">("day");
  const spans = (["day", "week"] as const).filter((k) => details[k]);
  if (!spans.length) return null;
  const shown = details[span] ? span : spans[0];
  return (
    <details className="upop-notes">
      <summary>
        <Icon id="i-chevron" className="chev" />
        {t.app.usageWhy}
      </summary>
      <div className="mini-tabs" role="tablist">
        {spans.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === shown} onClick={() => setSpan(k)}>
            {k === "day" ? m("Last 24 hours") : m("Last 7 days")}
          </button>
        ))}
      </div>
      {/* Both are laid out, one over the other: the menu grows upwards, so a change of height would
          take the tabs from under the pointer. */}
      <div className="upop-spans">
        {spans.map((k) => (
          <HabitList key={k} h={details[k] as Habits} hidden={k !== shown} />
        ))}
      </div>
    </details>
  );
}
