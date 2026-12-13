// What a turn draws besides text: tool rows, permission cards, subagents, reasoning, diffs.
import { memo, useEffect, useState } from "react";
import { AGENT_NAMES } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { cx, fmtElapsed, fmtSecs, tokenFmt } from "../../lib/format";
import { t } from "../../lib/i18n";
import { type Diff, type Item, settlePerm } from "../../state/chats";
import { signal } from "../../state/signals";
import { Icon } from "../Icon";

// "write" (a new or rewritten file) only comes from Claude; ACP agents call both "edit".
const TOOL_ICONS: Record<string, string> = {
  read: "i-eye",
  write: "i-feather",
  edit: "i-edit",
  delete: "i-trash",
  move: "i-move",
  search: "i-search",
  execute: "i-terminal",
  fetch: "i-globe",
  think: "i-chat",
  other: "i-tool",
};
export const toolIcon = (tool?: string) => (tool && TOOL_ICONS[tool]) || "i-tool";

/** Seconds since `start`, ticking while `end` is unknown. */
export function useClock(start: number | undefined, end: number | undefined) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (start === undefined || end !== undefined) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [start, end]);
  return start === undefined ? "" : fmtElapsed((end ?? Date.now()) - start);
}

// "Running git status" → ["Ran", "git status"] once done: the verb reads bright, the rest muted.
// A title that doesn't start with a known verb (ACP agents name their own) stays whole.
const VERBS = t.activity.verbs.split(";").map((v) => v.split("|"));
export function splitTitle(title: string, done: boolean): [string, string] {
  for (const [match, live, past] of VERBS)
    if (title.startsWith(`${match} `)) return [done ? past : live, title.slice(match.length + 1)];
  return ["", title];
}

export function Lines({ n }: { n?: [number, number] }) {
  if (!n || (!n[0] && !n[1])) return null;
  return (
    <span className="t-lines">
      <span className="add">+{n[0]}</span> <span className="del">−{n[1]}</span>
    </span>
  );
}

export const ToolRow = memo(function ToolRow({ it }: { it: Item & { k: "tool" } }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  // A tool first seen already finished has no start: its time was never measured, so none shows.
  const time = useClock(it.start, it.end);
  const live = it.status === "running" || it.status === "pending";
  const [verb, rest] = splitTitle(it.title, !live);
  return (
    <div className="tool" data-tool={it.tool} data-status={it.status}>
      <button
        className={cx("tool-head", live && "shimmer")}
        type="button"
        aria-expanded={open}
        disabled={!it.output} // nothing to expand until the tool has output
        data-tip={it.title}
        onClick={() => setOpen(!open)}
      >
        {verb && <span className="t-verb">{verb}</span>}
        <span className="t-rest">{rest}</span>
        <Lines n={it.lines} />
        <span className="tool-time">{live ? time : ""}</span>
        <Icon id="i-chevron" className="chev" />
      </button>
      {/* The picture the tool gave the agent (an image it read); a click toggles its full size. */}
      {it.image && (
        <button
          className={cx("tool-img", full && "full")}
          type="button"
          aria-label={t.code.imageZoom}
          aria-expanded={full}
          onClick={() => setFull(!full)}
        >
          <img alt={it.title} decoding="async" src={it.image} />
        </button>
      )}
      <pre
        className="tool-out"
        hidden={!open}
        ref={(el) => {
          if (el && it.id === "setup") el.scrollTop = el.scrollHeight;
        }}
      >
        {it.output}
      </pre>
    </div>
  );
});

// One hunk: the lines both sides share at the start and the end are context, whatever sits
// between them is the change. Right for an edit; a rewrite shows as all removed, all added.
function diffRows(oldText: string, newText: string) {
  // A file ending in a newline would otherwise end in a phantom empty line.
  const lines = (s: string) => {
    const l = s ? s.split("\n") : [];
    if (l.at(-1) === "") l.pop();
    return l;
  };
  const a = lines(oldText);
  const b = lines(newText);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const CTX = 3;
  const rows: [string, string][] = [];
  for (const line of a.slice(Math.max(0, s - CTX), s)) rows.push([" ", line]);
  for (const line of a.slice(s, a.length - e)) rows.push(["-", line]);
  for (const line of b.slice(s, b.length - e)) rows.push(["+", line]);
  for (const line of a.slice(a.length - e, a.length - e + CTX)) rows.push([" ", line]);
  return rows;
}

function DiffView({ d }: { d: Diff }) {
  const rows = diffRows(d.old, d.new);
  // Short diffs open by themselves; a long one is a click away.
  const [open, setOpen] = useState(rows.length <= 30);
  // The rest is one click away: a permission card must be able to show everything it approves.
  const [all, setAll] = useState(false);
  const MAX = all ? Number.POSITIVE_INFINITY : 400;
  return (
    <div className="diff">
      <button className="diff-head" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="diff-path">{d.path}</span>
        <span className="diff-counts">
          <span className="add">+{rows.filter((r) => r[0] === "+").length}</span>
          <span className="del">−{rows.filter((r) => r[0] === "-").length}</span>
        </span>
        <Icon id="i-chevron" className="chev" />
      </button>
      {/* biome-ignore lint/a11y/useSemanticElements: a labelled region of diff lines */}
      <div className="diff-body" role="region" aria-label={t.code.changesIn({ path: d.path })} hidden={!open}>
        {rows.slice(0, MAX).map(([sign, text], i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the rows never move
          <div key={i} className={`d-row ${sign === "+" ? "add" : sign === "-" ? "del" : "ctx"}`}>
            <span className="d-sign">{sign === "-" ? "−" : sign}</span>
            <span className="d-text">{text || " "}</span>
          </div>
        ))}
        {rows.length > MAX && (
          <button className="d-more" type="button" onClick={() => setAll(true)}>
            {t.code.moreLines({ n: rows.length - MAX })}
          </button>
        )}
      </div>
    </div>
  );
}

const OPTION_LABEL: Record<string, string> = {
  allow_once: t.code.allow,
  allow_always: t.code.allowAlways,
  reject_once: t.code.deny,
  reject_always: t.code.denyAlways,
};

export function permChoices(it: Item & { k: "perm" }) {
  const allow = it.options.find((o) => o.kind === "allow_once") ?? it.options.find((o) => o.kind.startsWith("allow"));
  const deny = it.options.find((o) => o.kind === "reject_once") ?? it.options.find((o) => o.kind.startsWith("reject"));
  return { allow, deny };
}

export function answerPerm(
  paneKey: number,
  conv: number,
  it: Item & { k: "perm" },
  optionId: string | null,
  allowed: boolean,
) {
  invoke("permission_answer", { id: it.id, option: optionId });
  settlePerm(conv, it.key, allowed ? t.code.allowed({ title: it.title }) : t.code.denied({ title: it.title }), allowed);
  signal(paneKey, "focusDraft");
}

export const PermCard = memo(function PermCard({
  it,
  paneKey,
  conv,
}: {
  it: Item & { k: "perm" };
  paneKey: number;
  conv: number;
}) {
  const name = AGENT_NAMES[it.agent];
  const { allow, deny } = permChoices(it);
  const s = it.settled;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: an alertdialog while it waits, a plain card once answered
    <div
      className={cx("perm", s && "done", s?.ok === true && "ok", s?.ok === false && "no")}
      role={s ? undefined : "alertdialog"}
      aria-label={t.code.asks({ agent: name })}
      tabIndex={-1}
      data-perm={it.key}
    >
      <div className="perm-head">
        <Icon id={toolIcon(it.tool)} />
        <span className="perm-what">
          {t.code.wants({ agent: name })}
          <b>{it.title}</b>
        </span>
        <span className="perm-status">{s?.label ?? ""}</span>
      </div>
      {/* Once answered the card is a one-line receipt: a long diff kept the thread stretched. */}
      {!s && it.detail && <pre className="perm-cmd">{it.detail}</pre>}
      {!s && it.diff && <DiffView d={it.diff} />}
      {!s && (
        <div className="perm-actions">
          {it.options.map((o) => {
            const isAllow = o.kind.startsWith("allow");
            return (
              <button
                key={o.id}
                type="button"
                className={cx("btn sm", o === allow && "primary", !isAllow && "deny")}
                data-tip={o.name && OPTION_LABEL[o.kind] !== o.name ? o.name : undefined}
                onClick={() => answerPerm(paneKey, conv, it, o.id, isAllow)}
              >
                {OPTION_LABEL[o.kind] ?? o.name}
                {o === allow && <kbd>Enter</kbd>}
                {o === deny && <kbd>Esc</kbd>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});

export const AgentCard = memo(function AgentCard({ it }: { it: Item & { k: "agent" } }) {
  const time = useClock(it.start, it.end);
  const bits: string[] = [];
  if (it.status === "running" && it.activity) bits.push(it.activity);
  if (it.tools) bits.push(t.code.agentTools({ n: it.tools }));
  if (it.tokens) bits.push(t.code.agentTokens({ n: tokenFmt.format(it.tokens) }));
  if (it.background) bits.push(t.code.agentBg);
  return (
    <div className={cx("agent", it.background && "bg")} data-status={it.status} data-agent-card={it.key}>
      <div className="agent-head">
        <Icon id="i-agent" />
        <span className="agent-role">{it.role}</span>
        <span className="agent-title">{it.title}</span>
        <span className="agent-time">{time || "0s"}</span>
      </div>
      <div className="agent-meta">{bits.join(" · ")}</div>
    </div>
  );
});

// Reasoning: open while it streams, folded into "Thought for 12s" once the answer (or a tool)
// starts. Plain text: it is never sent anywhere.
export const Think = memo(function Think({ it }: { it: Item & { k: "think" } }) {
  // Open while it streams; one already done (history, or shown again inside an activity line) starts closed.
  const [open, setOpen] = useState(!it.done);
  useEffect(() => {
    if (it.done) setOpen(false);
  }, [it.done]);
  return (
    <details className="think" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={cx("think-sum", !it.done && "shimmer")}>
        <span className="t-verb">{it.done ? t.activity.thoughtV : t.activity.thinkingV}</span>
        {it.done && <span className="t-rest">{fmtSecs(it.secs ?? 1)}</span>}
      </summary>
      <div
        className="think-body"
        ref={(el) => {
          // Pinned to the end while it streams, unless the user scrolled up in it.
          if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 40) el.scrollTop = el.scrollHeight;
        }}
      >
        {it.text.trimStart()}
      </div>
    </details>
  );
});
