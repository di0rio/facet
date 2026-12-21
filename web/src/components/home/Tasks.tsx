// The agent's own task list while it works, above the message box: the step it is on, and the
// whole list when opened. Only what the agent reports (ACP `plan`); nothing asks it for one.
import { useState } from "react";
import { t } from "../../lib/i18n";
import { useEntry, usePane } from "../../state/hooks";
import { Icon } from "../Icon";

export function Tasks({ paneKey }: { paneKey: number }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const plan = useEntry(conv, (e) => e?.plan);
  const [open, setOpen] = useState(false);
  if (!plan?.length) return null;
  const done = plan.filter((s) => s.status === "done").length;
  const now = plan.find((s) => s.status === "running") ?? plan.find((s) => s.status === "pending") ?? plan.at(-1);
  return (
    <div className="tasks">
      <button className="tasks-head" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="tasks-n">
          {done}/{plan.length}
        </span>
        <span className="ws-name">{now?.text}</span>
        <Icon id="i-chevron" className="chev" />
      </button>
      {open && (
        <ol className="tasks-list">
          {plan.map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the agent sends the whole list each time, with no ids
            <li key={i} data-status={s.status}>
              <span className="tasks-mark">{s.status === "done" && <Icon id="i-check" />}</span>
              <span>{s.text}</span>
              <span className="sr-only">{t.tasks[s.status]}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
