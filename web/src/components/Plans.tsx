// The sidebar's last row: how much of each plan is gone, a bar per agent that reports it.
import { Popover } from "@base-ui/react/popover";
import { useState } from "react";
import { AGENT_NAMES, AGENTS } from "../lib/agents";
import { cx } from "../lib/format";
import { m, t } from "../lib/i18n";
import { activeAccount, refreshUsage } from "../state/catalog";
import { useCatalog } from "../state/hooks";
import { UsageRows } from "./composer/UsageBody";
import { Icon } from "./Icon";

export function Plans() {
  const usage = useCatalog((s) => s.usage);
  const details = useCatalog((s) => s.details);
  useCatalog((s) => s.accounts);
  const [open, setOpen] = useState(false);
  const plans = AGENTS.flatMap((agent) => {
    const windows = usage[`${agent}:${activeAccount(agent)}`] ?? [];
    return windows.length ? [{ agent, windows, top: Math.max(...windows.map((w) => w.used)) }] : [];
  });
  const list = plans.map((p) => `${AGENT_NAMES[p.agent]} ${Math.round(p.top * 100)}%`).join(", ");
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o && plans.length > 0);
        // Each read can start the agent's own CLI: at most one every 30 seconds, only for what is shown.
        if (o) for (const p of plans) refreshUsage(p.agent, activeAccount(p.agent), 3e4);
      }}
    >
      <Popover.Trigger
        className="plans"
        aria-label={plans.length ? `${t.app.usageTitle}: ${list}` : t.app.planUsageNone}
        aria-disabled={!plans.length}
        data-tip={plans.length ? undefined : t.app.planNoData}
      >
        <Icon id="i-effort" />
        <span>{m("Usage")}</span>
        <span className="plans-bars">
          {plans.length
            ? plans.map((p) => (
                <i key={p.agent} data-agent={p.agent} className={cx(p.top >= 0.9 && "high")}>
                  <b style={{ height: `${Math.min(100, Math.max(6, p.top * 100))}%` }} />
                </i>
              ))
            : "—"}
        </span>
      </Popover.Trigger>
      <Popover.Portal keepMounted>
        <Popover.Positioner className="bu-pos" side="top" align="start" sideOffset={6} alignOffset={8}>
          <Popover.Popup className="menu glass plans-pop" aria-label={t.app.usageTitle}>
            {plans.map((p) => (
              // biome-ignore lint/a11y/useSemanticElements: a named group of rows
              <div key={p.agent} data-agent={p.agent} role="group" aria-label={AGENT_NAMES[p.agent]}>
                <div className="plans-agent">
                  <Icon id={`g-${p.agent}`} className="glyph" />
                  {AGENT_NAMES[p.agent]}
                </div>
                <UsageRows windows={p.windows} details={details[`${p.agent}:${activeAccount(p.agent)}`]} />
              </div>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
