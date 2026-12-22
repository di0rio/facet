// Where a task is, as a ring that fills as the work goes on. The shape says it, not only the colour.
import type { TaskState } from "../../lib/team";

export function StatusIcon({ state }: { state: TaskState }) {
  return (
    <svg className="team-status" data-state={state} viewBox="0 0 14 14" aria-hidden="true">
      {state === "plan" && <circle cx="7" cy="7" r="5.5" strokeDasharray="2 2.32" />}
      {state === "running" && (
        <>
          <circle cx="7" cy="7" r="5.5" />
          <path className="fill" d="M7 3.5a3.5 3.5 0 0 1 0 7z" />
        </>
      )}
      {state === "waiting" && (
        <>
          <circle cx="7" cy="7" r="5.5" />
          <path className="fill" d="M7 3.5a3.5 3.5 0 1 1-3.5 3.5H7z" />
        </>
      )}
      {state === "done" && (
        <>
          <circle className="fill" cx="7" cy="7" r="6.25" />
          <path className="mark" d="m4.4 7.2 1.8 1.8 3.4-3.6" />
        </>
      )}
      {state === "failed" && (
        <>
          <circle className="fill" cx="7" cy="7" r="6.25" />
          <path className="mark" d="m5 5 4 4M9 5 5 9" />
        </>
      )}
    </svg>
  );
}
