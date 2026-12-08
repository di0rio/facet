// Home screen cards: message activity (from the local history) and plan quota per agent.
import { useEffect, useRef, useState } from "react";
import { AGENT_NAMES, AGENTS } from "../../lib/agents";
import { invoke, listen } from "../../lib/api";
import { cx, fmtReset, tokenFmt } from "../../lib/format";
import { LOCALE_TAG, m, t } from "../../lib/i18n";
import { prefs } from "../../lib/storage";
import { activeAccount, refreshUsage, type Window } from "../../state/catalog";
import { useCatalog } from "../../state/hooks";
import { onSignal } from "../../state/signals";
import { fmtSpend } from "../composer/Rings";
import { Icon } from "../Icon";

type Activity = { days: { date: string; count: number }[]; messages: number; conversations: number; tokens?: number };

// Local calendar date as YYYY-MM-DD (toISOString would shift it to UTC).
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDay = (key: string) => {
  const [y, mo, d] = key.split("-").map(Number);
  return new Date(y, mo - 1, d);
};
const plural = (n: number, one: (v: { n: number }) => string, many: (v: { n: number }) => string) =>
  (n === 1 ? one : many)({ n });

// Cell size and gap from .heat in style.css: the grid shows as many weeks as fit the card.
const CELL = 18;
const GAP = 4;
type Range = "7" | "30" | "all";

function Heat({ data, range, width }: { data: Activity; range: Range; width: number }) {
  const counts = new Map(data.days.map((d) => [d.date, d.count]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let start = new Date(today);
  if (range === "all") {
    // Cap at a year so the grid stays readable; the totals still cover everything.
    const first = data.days.length ? parseDay(data.days[0].date) : today;
    const yearAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 364);
    const weekAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    start = new Date(Math.min(Math.max(+first, +yearAgo), +weekAgo));
  } else {
    start.setDate(start.getDate() - (Number(range) - 1));
  }
  // Days before the range still get a square, so the card is always full; they are dimmed.
  const inRange = new Date(start);
  const fit = Math.max(1, Math.floor((width + GAP) / (CELL + GAP)));
  const weeks = Math.ceil((start.getDay() + Math.round((+today - +start) / 864e5) + 1) / 7);
  if (fit > weeks) start.setDate(start.getDate() - (fit - weeks) * 7);
  const max = Math.max(1, ...counts.values());
  const cells = [];
  // Columns are weeks (Sunday on top), so the first day sits at its weekday row.
  for (let i = 0; i < start.getDay(); i++) cells.push(<i key={`pad${i}`} data-future="" />);
  for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const n = counts.get(dayKey(d)) || 0;
    cells.push(
      <i
        key={dayKey(d)}
        data-out={d < inRange ? "" : undefined}
        data-l={n ? String(Math.ceil((4 * n) / max)) : undefined}
        data-tip={`${d.toLocaleDateString(LOCALE_TAG, { day: "numeric", month: "short" })}: ${plural(n, t.home.message, t.home.messages)}`}
      />,
    );
  }
  return <>{cells}</>;
}

function ActivityCard() {
  const [range, setRange] = useState<Range>(() => {
    const r = prefs.get("facet.activityRange");
    return r === "7" || r === "30" || r === "all" ? r : "30";
  });
  const [data, setData] = useState<Activity | null | undefined>(undefined);
  const [width, setWidth] = useState(0);
  const heat = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const load = async () => {
      const mine = ++seq.current;
      try {
        const d = await invoke<Activity>("activity", { range });
        if (mine === seq.current) setData(d);
      } catch {
        if (mine === seq.current) setData(null);
      }
    };
    load();
    // Whenever the history changes or the home view comes back (new chat).
    const offs = [listen("conversations", load), onSignal(-1, "home", load)];
    return () => {
      for (const off of offs) off();
    };
  }, [range]);

  // Only the width changes the number of weeks; redrawing changes the height, which must not loop.
  useEffect(() => {
    const el = heat.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tabs: [Range, string][] = [
    ["7", m("7 days")],
    ["30", m("30 days")],
    ["all", m("all")],
  ];
  return (
    <section className="card glass" aria-labelledby="act-title">
      <div className="card-head">
        <h3 id="act-title">{m("Activity")}</h3>
        <div className="mini-tabs" role="tablist" aria-label={m("Period")}>
          {tabs.map(([r, label]) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={range === r}
              onClick={() => {
                setRange(r);
                prefs.set("facet.activityRange", r);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="heat" ref={heat} role="img" aria-label={m("Messages per day")}>
        {data && width > 0 && <Heat data={data} range={range} width={width} />}
      </div>
      <p className="card-foot">
        {data
          ? `${plural(data.messages, t.home.message, t.home.messages)} · ${plural(data.conversations, t.home.chat, t.home.chats)}${data.tokens ? ` · ${tokenFmt.format(data.tokens)} tokens` : ""}`
          : "—"}
      </p>
    </section>
  );
}

function QuotaCard({ paneWide }: { paneWide: boolean }) {
  const [wideWanted, setWide] = useState(prefs.get("facet.quotaWide") === "1");
  const usage = useCatalog((s) => s.usage);
  const spend = useCatalog((s) => s.spend);
  useCatalog((s) => s.accounts);
  // Below 900px of pane the card has no room to expand (style.css hides the toggle there too).
  const wide = wideWanted && paneWide;
  const label = wideWanted ? t.common.collapse : t.common.expand;

  // Claude only reports its windows during a turn, so it stays "—" until the first reply. Each
  // read can start a CLI process, so the first ones are spread out after launch.
  useEffect(() => {
    const ids = AGENTS.map((agent, i) => setTimeout(() => refreshUsage(agent, activeAccount(agent)), 4000 + i * 4000));
    return () => ids.forEach(clearTimeout);
  }, []);

  const rows = [];
  const empty: string[] = []; // agents with nothing to show share one line instead of a "—" each
  for (const agent of AGENTS) {
    const windows: Window[] | undefined = usage[`${agent}:${activeAccount(agent)}`];
    const head = (
      <div className="q-agent">
        <Icon id={`g-${agent}`} className="glyph" />
        {AGENT_NAMES[agent]}
      </div>
    );
    // The narrow column lists only agents with data; expanding shows the rest as "—".
    if (!wide && !windows?.length && !spend[agent]) continue;
    if (!windows?.length && spend[agent]) {
      rows.push(
        <div className="q-row" key={agent}>
          {head}
          <div className="q-spend">{fmtSpend(spend[agent])}</div>
        </div>,
      );
      continue;
    }
    if (!windows?.length) {
      empty.push(agent);
      continue;
    }
    // Narrow column: only the tightest window, which is the one that can block the agent.
    const shown = wide ? windows : [windows.reduce((a, b) => (b.used > a.used ? b : a))];
    rows.push(
      <div className="q-row" key={agent}>
        {head}
        {shown.map((w) => {
          const pct = Math.round(w.used * 100);
          return (
            <div
              key={w.name}
              className={cx("q-win", w.used >= 0.9 ? "high" : w.used >= 0.7 && "warn")}
              data-tip={
                t.home.used({ window: w.name, pct }) +
                (w.resetsAt
                  ? t.app.resets({ when: fmtReset(w.resetsAt) })
                  : w.resetsText
                    ? t.app.resets({ when: w.resetsText })
                    : "")
              }
            >
              <span>{w.name}</span>
              <span className="q-bar">
                <b style={{ width: `${Math.min(100, pct)}%` }} />
              </span>
              <span>{pct}%</span>
            </div>
          );
        })}
      </div>,
    );
  }
  if (empty.length && wide) {
    rows.push(
      <div
        className="q-empty"
        key="empty"
        data-tip={empty.map((a) => AGENT_NAMES[a as keyof typeof AGENT_NAMES]).join(", ")}
      >
        {empty.map((a) => (
          <Icon key={a} id={`g-${a}`} className="glyph" />
        ))}
        {t.home.noData}
      </div>,
    );
  }
  if (!rows.length) {
    rows.push(
      <div className="q-row" key="none">
        —
      </div>,
    );
  }
  return (
    <section
      className="card glass quota-card"
      id="quota-card"
      aria-labelledby="quota-title"
      data-wide={wideWanted ? "" : undefined}
    >
      <div className="card-head">
        <h3 id="quota-title">{m("Usage")}</h3>
        <button
          className="icon-btn quota-toggle"
          type="button"
          aria-expanded={wideWanted}
          aria-label={t.home.usageToggle({ action: label })}
          data-tip={label}
          onClick={() => {
            setWide(!wideWanted);
            prefs.set("facet.quotaWide", wideWanted ? "0" : "1");
          }}
        >
          <Icon id="i-panel" />
        </button>
      </div>
      <div className="quota">{rows}</div>
    </section>
  );
}

export function HomeCards({ paneWide }: { paneWide: boolean }) {
  return (
    <div className="cards" id="home-cards">
      <ActivityCard />
      <QuotaCard paneWide={paneWide} />
    </div>
  );
}
