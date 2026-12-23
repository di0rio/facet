// What a turn draws besides text: tool rows, permission cards, subagents, reasoning, diffs.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AGENT_NAMES } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { composing, cx, fmtElapsed, fmtSecs, tokenFmt } from "../../lib/format";
import { t } from "../../lib/i18n";
import { highlightLine } from "../../lib/markdown";
import { type Diff, type Item, type PermOption, settlePerm } from "../../state/chats";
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

type DiffRow = { sign: " " | "-" | "+"; text: string; n?: number };
// One hunk: the lines both sides share at the start and the end are context, whatever sits
// between them is the change. Right for an edit; a rewrite shows as all removed, all added.
function diffRows(oldText: string, newText: string, first?: number | null): DiffRow[] {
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
  // A removed line by its number in the old file, the others by theirs in the new one.
  const cut = (sign: DiffRow["sign"], from: string[], i: number, j: number) =>
    from.slice(i, j).map((text, k) => ({ sign, text, n: first ? first + i + k : undefined }));
  return [
    ...cut(" ", b, Math.max(0, s - CTX), s),
    ...cut("-", a, s, a.length - e),
    ...cut("+", b, s, b.length - e),
    ...cut(" ", b, b.length - e, b.length - e + CTX),
  ];
}

/** All of the change is there, scrolled: what is approved is never behind a click. */
function DiffBody({ d, rows }: { d: Diff; rows: DiffRow[] }) {
  // Past this many it is only drawn on request: a rewritten file can have thousands.
  const [all, setAll] = useState(false);
  const shown = useMemo(() => (all ? rows : rows.slice(0, 400)), [all, rows]);
  const html = useMemo(() => shown.map((r) => highlightLine(r.text, d.path)), [shown, d.path]);
  const digits = String(rows.reduce((n, r) => Math.max(n, r.n ?? 0), 0)).length;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled region of diff lines
    <div className="ask-code" role="region" aria-label={t.code.changesIn({ path: d.path })}>
      {shown.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the rows never move
        <div key={i} className={cx("d-row", r.sign === "+" && "add", r.sign === "-" && "del")}>
          {d.line && (
            <span className="d-num" style={{ width: `${digits}ch` }}>
              {r.n}
            </span>
          )}
          <span className="d-sign">{r.sign === "-" ? "−" : r.sign}</span>
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: escaped by highlightLine */}
          <span className="d-text" dangerouslySetInnerHTML={{ __html: html[i] || " " }} />
        </div>
      ))}
      {rows.length > shown.length && (
        <button className="d-more" type="button" onClick={() => setAll(true)}>
          {t.code.moreLines({ n: rows.length - shown.length })}
        </button>
      )}
    </div>
  );
}

const OPTION_LABEL: Record<string, string> = {
  allow_once: t.code.yes,
  allow_always: t.code.yesAlways,
  reject_once: t.code.no,
  reject_always: t.code.noAlways,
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
  settlePerm(conv, it.key, allowed ? t.code.allowed : t.code.denied, allowed);
  signal(paneKey, "focusDraft");
}

// "Edit file src/a.ts" → ["Edit", "src/a.ts"], in the user's language. A title that starts with none
// of these (ACP agents write their own) goes through the tools' verbs, and else stays whole.
const ASKS = t.code.askVerbs.split(";").map((v) => v.split("|"));
function askTitle(title: string): [string, string] {
  for (const [match, verb] of ASKS)
    if (title === match || title.startsWith(`${match} `)) return [verb, title.slice(match.length + 1)];
  return splitTitle(title, false);
}

/** A question and its answers, one a line, as Grok Build asks: the first is what Enter gives. */
export const PermCard = memo(function PermCard({
  it,
  paneKey,
  conv,
}: {
  it: Item & { k: "perm" };
  paneKey: number;
  conv: number;
}) {
  const { allow, deny } = permChoices(it);
  const [verb, rest] = askTitle(it.title);
  const d = it.diff;
  const rows = useMemo(() => (d ? diffRows(d.old, d.new, d.line) : []), [d]);
  // The answer the arrows are on.
  const [at, setAt] = useState(0);
  const [note, setNote] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const s = it.settled;
  // Allowed, the tool's own row says what happened. Refused, nothing else would.
  if (s?.ok) return null;
  if (s)
    return (
      <div className="tool" data-status={s.ok === false ? "failed" : "stopped"} data-perm={it.key}>
        <div className="tool-head" data-tip={it.detail ?? d?.path ?? it.title}>
          <span className="t-verb">{s.label}</span>
          <span className="t-rest">{it.detail ?? (rest || verb)}</span>
        </div>
      </div>
    );
  const yes = it.options.filter((o) => o.kind.startsWith("allow") && o !== allow);
  const no = it.options.filter((o) => !o.kind.startsWith("allow") && o !== deny);
  const answers = [allow, ...yes, deny, ...no].filter((o): o is PermOption => !!o);
  const give = (o: PermOption) =>
    answerPerm(
      paneKey,
      conv,
      it,
      // Only Claude's protocol takes words with a refusal (src/claude.rs).
      o === deny && note.trim() ? `${o.id}:${note.trim()}` : o.id,
      o.kind.startsWith("allow"),
    );
  const go = (i: number) => {
    const n = (i + answers.length) % answers.length;
    setAt(n);
    list.current?.querySelectorAll<HTMLElement>(".ask-pick")[n]?.focus();
  };
  const slash = d && rest === d.path ? rest.lastIndexOf("/") + 1 : 0;
  return (
    <div
      className="ask"
      role="alertdialog"
      aria-label={t.code.asks({ agent: AGENT_NAMES[it.agent] })}
      tabIndex={-1}
      data-perm={it.key}
      onKeyDown={(e) => {
        const typing = e.target instanceof HTMLInputElement;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          go(at + (e.key === "ArrowDown" ? 1 : -1));
        } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && answers[Number(e.key) - 1]) {
          e.preventDefault();
          give(answers[Number(e.key) - 1]);
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setAt(0);
      }}
    >
      <div className="ask-head">
        <span className="ask-what">
          {verb && <span className="t-verb">{verb}</span>} {rest.slice(slash)}
          {slash > 0 && <small>{rest.slice(0, slash - 1)}</small>}
          {d && !it.title.includes(d.path) && <small>{d.path}</small>}
        </span>
        <Lines n={[rows.filter((r) => r.sign === "+").length, rows.filter((r) => r.sign === "-").length]} />
      </div>
      {it.detail && (
        <pre className="ask-code cmd">
          {it.tool === "execute" ? (
            // biome-ignore lint/security/noDangerouslySetInnerHtml: escaped by highlightLine
            <code dangerouslySetInnerHTML={{ __html: highlightLine(it.detail, "a.sh") }} />
          ) : (
            it.detail
          )}
        </pre>
      )}
      {d && <DiffBody d={d} rows={rows} />}
      <div className="ask-list" ref={list}>
        {answers.map((o, i) => (
          <div key={o.id} className={cx("ask-row", i === at && "on")}>
            <button
              className={cx("ask-pick", o === deny && it.agent === "claude" && "short")}
              type="button"
              data-tip={o.name && OPTION_LABEL[o.kind] !== o.name ? o.name : undefined}
              onFocus={() => setAt(i)}
              onClick={() => give(o)}
            >
              <span className="ask-n">{i + 1}</span>
              {OPTION_LABEL[o.kind] ?? o.name}
            </button>
            {o === deny && it.agent === "claude" && (
              <input
                value={note}
                placeholder={t.code.noInstead}
                aria-label={t.code.noInstead}
                onFocus={() => setAt(i)}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (composing(e)) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    give(o);
                  } else if (e.key === "Escape") {
                    // Out of the words, not out of the question.
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.closest<HTMLElement>(".ask")?.focus();
                  }
                }}
              />
            )}
            {o === allow && <kbd>Enter</kbd>}
            {o === deny && <kbd>Esc</kbd>}
          </div>
        ))}
      </div>
    </div>
  );
});

type AgentItem = Item & { k: "agent" };
const AgentRow = memo(function AgentRow({ it }: { it: AgentItem }) {
  const time = useClock(it.start, it.end) || "0s";
  const spent: string[] = [];
  if (it.tools) spent.push(t.code.agentTools({ n: it.tools }));
  if (it.tokens) spent.push(t.code.agentTokens({ n: tokenFmt.format(it.tokens) }));
  if (it.background) spent.push(t.code.agentBg);
  // Until it does something, an agent reports its own title as what it is doing.
  const doing = it.status === "running" && it.activity !== it.title ? it.activity : undefined;
  return (
    <div
      className="agent"
      data-status={it.status}
      data-agent-card={it.key}
      data-tip={[it.title, spent.join(" · ")].filter(Boolean).join("\n")}
    >
      <span className="agent-mark" />
      <span className="agent-role">{it.role}</span>
      <span className="agent-title">{doing ?? it.title}</span>
      <span className="agent-end">{it.status === "running" ? time : `${t.agentEnd[it.status]} · ${time}`}</span>
    </div>
  );
});

/** Subagents started one after the other, as one list. */
export function AgentCards({ agents }: { agents: AgentItem[] }) {
  return (
    <div className="agents">
      {agents.map((it) => (
        <AgentRow key={it.key} it={it} />
      ))}
    </div>
  );
}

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
