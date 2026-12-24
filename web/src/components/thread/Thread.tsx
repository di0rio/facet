// The conversation on screen. Items come from state/chats.ts; each one only redraws when it
// changes, so a streaming reply costs one block per frame.
import { Fragment, memo, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useStore } from "zustand";
import type { Step } from "../../lib/activity";
import { backendError } from "../../lib/errors";
import { focusIfLost } from "../../lib/focus";
import { composing, copyText, cx, reduceMotion, tokenFmt } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { type ListBlock, renderBlocks } from "../../lib/markdown";
import { firstShown, STEP } from "../../lib/tail";
import { isTeamPrompt } from "../../lib/team";
import {
  addNotice,
  branch,
  carryOutPlan,
  permissionPick,
  pickAccount,
  pickAccountEverywhere,
  pickedAccount,
  redo,
  rewind,
} from "../../state/actions";
import { botOf, bots } from "../../state/bots";
import { catalog, pickedModel } from "../../state/catalog";
import { getEntry, type Item, type Usage } from "../../state/chats";
import { useCatalog, useEntry, useLayout, usePane, useUi } from "../../state/hooks";
import { getPane, hasKeys, layout } from "../../state/panes";
import { signal, useSignal } from "../../state/signals";
import { toast } from "../../state/ui";
import { FileChips, SkillChip } from "../composer/Chips";
import { Icon } from "../Icon";
import { Activity } from "./Activity";
import { AgentCards, answerPerm, PermCard, permChoices, Think, ToolRow } from "./Blocks";

// One number for what the turn cost the plan: cache reads weigh what they are priced at, a
// twentieth of fresh input on Claude's Opus and Sonnet 5.5, a fortieth on Fable 5.2, a tenth
// elsewhere. The CLI rereads the whole context from cache on every model call (a tool-using turn
// makes several), so counted in full a normal coding turn read "200K tokens". The split stays in
// the tooltip.
function cacheShare(agent: string) {
  if (agent !== "claude") return 10;
  return ({ fable: 40, haiku: 10 } as Record<string, number>)[pickedModel("claude")] ?? 20;
}
export const usageTotal = (u: Usage, agent: string) =>
  u.tokensIn + u.cacheWrite + u.tokensOut + Math.round(u.cacheRead / cacheShare(agent));
export const usageTip = (u: Usage) =>
  t.app.usageTip({
    fresh: tokenFmt.format(u.tokensIn + u.cacheWrite),
    out: tokenFmt.format(u.tokensOut),
    cache: tokenFmt.format(u.cacheRead),
  });

const Blocks = memo(function Blocks({ text, streaming }: { text: string; streaming: boolean }) {
  const blocks = renderBlocks(text, streaming);
  return (
    <>
      {blocks.map((b, i) =>
        typeof b === "string" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <Block key={i} html={b} />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <List key={i} b={b} />
        ),
      )}
    </>
  );
});
// A list keeps one element per item: a streamed item only touches its own <li>.
function List({ b }: { b: ListBlock }) {
  const items = b.items.map((html, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: items only grow at the end
    <ListItem key={i} html={html} />
  ));
  return <div className="md-block">{b.ordered ? <ol start={b.start ?? undefined}>{items}</ol> : <ul>{items}</ul>}</div>;
}
const ListItem = memo(function ListItem({ html }: { html: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by DOMPurify in renderBlocks
  return <li dangerouslySetInnerHTML={{ __html: html }} />;
});

// A block whose HTML did not change keeps its DOM, so a selection in it survives the stream.
// display: contents keeps the block's own element a direct child of the message, as before.
const Block = memo(function Block({ html }: { html: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by DOMPurify in renderBlocks
  return <div className="md-block" dangerouslySetInnerHTML={{ __html: html }} />;
});

type Bar = {
  paneKey: number;
  busy: boolean;
  last: boolean;
  openId: string | null;
  /** A tool, reasoning or a question comes right after: text and activity read as one flow. */
  midTurn: boolean;
};

function Actions({
  kind,
  text,
  onEdit,
  onRewind,
  onBranch,
  bar,
  asking,
  usage,
}: {
  kind: "user" | "assistant";
  text: string;
  onEdit?: () => void;
  onRewind?: () => void;
  onBranch?: () => void;
  bar: Bar;
  asking?: boolean;
  usage?: ReactNode;
}) {
  const btn = (act: string, label: string, icon: string, hidden: boolean, onClick: () => void) => (
    <button
      className="icon-btn"
      type="button"
      data-act={act}
      aria-label={label}
      data-tip={label}
      hidden={hidden}
      onClick={onClick}
    >
      <Icon id={icon} />
    </button>
  );
  const copy = btn("copy", t.common.copy, "i-copy", !text, async () =>
    toast((await copyText(text)) ? t.common.copied : t.common.copyFailed),
  );
  // From the anchored edge (right for the user, left for the agent) outwards: the ones that come and
  // go with the turn sit last, so they never move the others.
  return (
    <div
      className={cx(
        "msg-actions",
        kind,
        asking && "asking",
        kind === "assistant" && bar.last && !bar.busy && "last",
        bar.midTurn && !asking && "mid-turn",
      )}
      role="toolbar"
      aria-label={t.app.messageActions}
    >
      {kind === "user" ? (
        <>
          {btn("edit", t.common.edit, "i-edit", bar.busy || !bar.last, () => onEdit?.())}
          {btn("rewind", t.app.rewindHere, "i-undo", bar.busy || !bar.openId, () => onRewind?.())}
          {copy}
        </>
      ) : (
        <>
          {copy}
          {btn("branch", t.app.branchHere, "i-branch", bar.busy || !bar.openId, () => onBranch?.())}
          {btn("regen", t.app.regenerate, "i-refresh", bar.busy || !bar.last, () => redo(bar.paneKey))}
        </>
      )}
      {usage}
    </div>
  );
}

// Primitive props only: a message redraws when it or its own buttons change, not every frame.
const UserMsg = memo(function UserMsg(props: { it: Item & { k: "user" }; code: boolean } & Bar) {
  const { it, code } = props;
  const bar: Bar = {
    paneKey: props.paneKey,
    busy: props.busy,
    last: props.last,
    openId: props.openId,
    midTurn: props.midTurn,
  };
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [value, setValue] = useState(it.text);
  const row = useRef<HTMLDivElement>(null);
  // Closing the editor or the question gives the focus back to the button that opened it.
  const backTo = (act: string) =>
    focusIfLost(() => row.current?.nextElementSibling?.querySelector(`[data-act="${act}"]`));
  const closeEdit = () => {
    setEditing(false);
    backTo("edit");
  };
  const closeAsk = () => {
    setAsking(false);
    backTo("rewind");
  };
  const commit = () => {
    const v = value.trim();
    if (!v) return;
    setEditing(false);
    redo(bar.paneKey, v);
  };
  return (
    <>
      <div ref={row} className={cx("msg user acted", it.restored && "restored", editing && "editing")}>
        <div className="bubble" hidden={editing}>
          {(it.skills.length > 0 || it.files.length > 0) && (
            <div className="chips">
              {it.skills.map((s) => (
                <SkillChip key={s} name={s} />
              ))}
              <FileChips files={it.files} />
            </div>
          )}
          {it.text}
        </div>
        {editing && (
          // biome-ignore lint/a11y/noStaticElementInteractions: Esc from the box or its buttons
          <div
            className="msg-edit"
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              closeEdit();
            }}
          >
            <textarea
              // biome-ignore lint/a11y/noAutofocus: the edit box opens on the user's click
              autoFocus
              value={value}
              aria-label={t.app.editMessage}
              onChange={(e) => setValue(e.target.value)}
              onFocus={(e) => e.currentTarget.setSelectionRange(value.length, value.length)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !composing(e)) {
                  e.preventDefault();
                  commit();
                }
              }}
            />
            <div className="msg-edit-bar">
              <button className="btn" type="button" onClick={closeEdit}>
                {t.common.cancel}
              </button>
              <button className="btn primary" type="button" onClick={commit}>
                {t.app.saveRegen}
              </button>
            </div>
          </div>
        )}
      </div>
      <Actions
        kind="user"
        text={it.text}
        bar={bar}
        asking={asking}
        onEdit={() => {
          if (bar.busy) return;
          setValue(it.text);
          setEditing(true);
        }}
        onRewind={() => setAsking(!asking)}
      />
      {/* "Rewind here", asked inline under the message. */}
      {asking && (
        // biome-ignore lint/a11y/noStaticElementInteractions: Esc from either answer
        <div
          className="msg-ask"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            closeAsk();
          }}
        >
          <span>{code ? t.app.rewindAskCode : t.app.rewindAsk}</span>
          <button className="btn sm danger" type="button" onClick={() => rewind(bar.paneKey, it.key)}>
            {t.app.rewind}
          </button>
          <button
            className="btn sm"
            type="button"
            // biome-ignore lint/a11y/noAutofocus: the question takes the focus, as before
            autoFocus
            onClick={closeAsk}
          >
            {t.common.cancel}
          </button>
        </div>
      )}
    </>
  );
});

function ErrorNote({ message, bar }: { message: string; bar: Bar }) {
  const p = getPane(bar.paneKey);
  const agent = p ? (p.convAgent ?? p.agent) : "claude";
  const [gone, setGone] = useState<Set<string>>(new Set());
  // A usage limit: offer the agent's other accounts, one click away.
  const others = /limit|429|quota|rate/i.test(message)
    ? catalog.getState().accounts[agent].filter((a) => p && a.id !== pickedAccount(p, agent) && !gone.has(a.id))
    : [];
  const many = Object.keys(layout.getState().panes).length > 1;
  return (
    <div className="msg-error" role="alert">
      {/* Translated here, not when it arrives: errors replayed from the database are English. */}
      {backendError(message)}
      {others.map((a) => (
        <span key={a.id}>
          {" "}
          <button
            className="btn sm"
            type="button"
            onClick={() => {
              pickAccount(bar.paneKey, agent, a.id);
              signal(bar.paneKey, "focusDraft");
              setGone(new Set([...gone, a.id]));
              addNotice(bar.paneKey, t.app.nowUsing({ name: a.label }));
            }}
          >
            {t.app.switchTo({ name: a.label })}
          </button>
          {/* Other chats side by side hit the same limit: one click moves them all. */}
          {many && (
            <>
              {" "}
              <button
                className="btn sm"
                type="button"
                onClick={() => {
                  pickAccountEverywhere(agent, a.id);
                  signal(bar.paneKey, "focusDraft");
                  setGone(new Set([...gone, a.id]));
                  addNotice(bar.paneKey, t.app.nowUsing({ name: a.label }));
                }}
              >
                {t.app.switchAllTo({ name: a.label })}
              </button>
            </>
          )}
        </span>
      ))}
    </div>
  );
}

const AssistantMsg = memo(function AssistantMsg(props: { it: Item & { k: "assistant" }; agent: string } & Bar) {
  const { it, agent } = props;
  const bar: Bar = {
    paneKey: props.paneKey,
    busy: props.busy,
    last: props.last,
    openId: props.openId,
    midTurn: props.midTurn,
  };
  const acted = !it.streaming && !!(it.text || it.error);
  return (
    <>
      <div className={cx("msg assistant", it.restored && "restored", it.streaming && "streaming", acted && "acted")}>
        <Blocks text={it.text} streaming={it.streaming} />
        {it.error && <ErrorNote message={it.error} bar={bar} />}
      </div>
      {acted && (
        <Actions
          kind="assistant"
          text={it.text}
          bar={bar}
          onBranch={() => branch(bar.paneKey, it.key)}
          usage={
            it.usage && (
              <span className="msg-usage" title={usageTip(it.usage)}>
                {t.app.tokens({ n: tokenFmt.format(usageTotal(it.usage, agent)) })}
              </span>
            )
          }
        />
      )}
    </>
  );
});

function BotBrief({ text }: { text: string }) {
  return (
    <details className="bot-brief">
      <summary>
        {t.bots.brief}
        <Icon id="i-chevron" className="chev" />
      </summary>
      <p>{text}</p>
    </details>
  );
}

/** Under a plan: it starts with a click, or goes on being talked about. */
function PlanGo({ paneKey }: { paneKey: number }) {
  useCatalog((s) => s.picks);
  return (
    <div className="plan-go">
      <button
        className="btn primary"
        type="button"
        data-tip={t.modes.carryOutIn({ name: t.modes[permissionPick()] })}
        onClick={() => carryOutPlan(paneKey)}
      >
        {t.modes.carryOut}
      </button>
      <span>{t.modes.orChange}</span>
    </div>
  );
}

const SPIN_GLYPHS = ["·", "✢", "✳", "✶", "✻", "✽"];
// While an agent works: Claude Code's spinner (a glyph that blooms back and forth, and the
// seconds so far).
function Spinner({ from, thinking }: { from: number; thinking: boolean }) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setFrame((f) => f + 1), 120);
    return () => clearInterval(id);
  }, []);
  const n = SPIN_GLYPHS.length;
  const k = frame % (2 * n - 2);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const secs = Math.floor((Date.now() - from) / 1000);
  const time = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
  return (
    // the thread's aria-busy already says it
    <div className="spinner" aria-hidden="true">
      <span className="spin-glyph">{reduced ? "✻" : SPIN_GLYPHS[k < n ? k : 2 * n - 2 - k]}</span>
      <span className="spin-verb">{thinking ? t.activity.thinkingV : t.app.working}…</span>
      <span className="spin-meta">{time}</span>
    </div>
  );
}

// Two or more tools and reasoning blocks in a row fold into one activity line; a lone one keeps
// its own row, since a summary of one step says nothing the step doesn't. Subagents started together
// are one list.
type Agents = { k: "agents"; key: number; agents: (Item & { k: "agent" })[] };
function group(items: Item[]): (Item | Agents | Step[])[] {
  const out: (Item | Agents | Step[])[] = [];
  let run: Step[] = [];
  const flush = () => {
    if (run.length > 1) out.push(run);
    else out.push(...run);
    run = [];
  };
  for (const it of items) {
    // Reasoning still streaming stays out, on its own row, so it can be read as it comes.
    if (it.k === "tool" || (it.k === "think" && it.done)) run.push(it);
    else {
      flush();
      const last = out.at(-1);
      if (it.k !== "agent") out.push(it);
      else if (last && !Array.isArray(last) && last.k === "agents") last.agents.push(it);
      else out.push({ k: "agents", key: it.key, agents: [it] });
    }
  }
  flush();
  return out;
}

const rowKey = (r: Item | Agents | Step[]) => (Array.isArray(r) ? r[0].key : r.key);

export function Thread({ paneKey }: { paneKey: number }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const openId = usePane(paneKey, (p) => p.openId);
  const code = usePane(paneKey, (p) => p.mode === "code");
  const planning = usePane(paneKey, (p) => p.planning);
  const entry = useEntry(conv, (e) => e);
  const focused = useLayout((s) => hasKeys(s, paneKey));
  const el = useRef<HTMLElement>(null);
  const stick = useRef(true);

  const items = entry?.items ?? [];
  const busy = entry?.busy ?? false;
  const agent = entry?.agent ?? "claude";
  const isBot = useStore(bots, (s) => !!botOf(s.list, openId));
  const firstRun = useStore(bots, (s) => botOf(s.list, openId)?.runs.at(-1) === openId);
  const brief = isBot ? items.find((it) => it.k === "user")?.key : undefined;
  // Only the end of a long chat is drawn: building all of 200 messages froze the window for half a
  // second. The rest comes a few rows at a time, well before the user scrolls up to it.
  const rows = group(items);
  const finding = useUi((s) => s.findPane === paneKey); // the search reads the page: all of it is there
  const [shown, setShown] = useState({ conv: -1, from: 0 });
  let from = shown.from;
  if (shown.conv !== conv || (finding && from)) {
    from = finding
      ? 0
      : firstShown(rows.map(rowKey), busy ? rows.findLastIndex((r) => "k" in r && r.k === "user") : -1);
    setShown({ conv, from });
  }
  const start = Math.max(0, from ? rows.findIndex((r) => rowKey(r) >= from) : 0);
  const lastUser = items.findLast((it) => it.k === "user")?.key;
  const lastAgent = items.findLast((it) => it.k === "assistant" && !it.streaming && (it.text || it.error))?.key;
  const think = entry?.think != null ? items.find((it) => it.key === entry.think) : undefined;

  // Follows the end while the user is there; a new message of theirs always brings it back.
  const lastKey = items.at(-1)?.key;
  const lastKind = items.at(-1)?.k;
  // A notice under a plan (a model switched to carry it out) does not take its button.
  const end = items.findLast((it) => it.k !== "notice");
  // Tells the composer when the view is away from the end, for its "jump to latest" button.
  // Checked on scroll and after every render: growth below the fold fires no scroll event.
  const away = useRef(false);
  // Reads only the DOM, so the ResizeObserver below can call it without a stale closure.
  const syncAway = () => {
    const t = el.current;
    const a = !!t && t.childElementCount > 0 && t.scrollHeight - t.scrollTop - t.clientHeight >= 40;
    if (a === away.current) return;
    away.current = a;
    signal(paneKey, "awayFromEnd", a);
  };
  // The row that was on top when older ones went in above it, and where it was on screen.
  const held = useRef<{ row: Element; top: number } | null>(null);
  const growing = useRef(0);
  const quiet = useRef(0);
  const scrolled = useRef(0);
  const grow = () => {
    growing.current = 0;
    const row = el.current?.firstElementChild;
    if (!start || !row) return;
    held.current = { row, top: row.getBoundingClientRect().top };
    // Old messages coming in are not news: the live region would read them out.
    const t = row.parentElement;
    t?.setAttribute("aria-live", "off");
    clearTimeout(quiet.current);
    quiet.current = window.setTimeout(() => t?.setAttribute("aria-live", "polite"), 300);
    setShown({ conv, from: start > STEP ? rowKey(rows[start - STEP]) : 0 });
  };
  const growRef = useRef(grow);
  growRef.current = grow;
  /** Keeps three screens of older messages above the view, one step per frame. */
  const fill = () => {
    const t = el.current;
    if (!start || !t?.clientHeight || t.scrollTop > t.clientHeight * 3) return;
    if (t.scrollHeight <= t.clientHeight) return grow(); // short messages: fills the screen before it is painted
    // Drawn in the same frame it is measured: a scroll in between would be undone.
    growing.current ||= requestAnimationFrame(() => flushSync(() => growRef.current()));
  };
  useEffect(() => () => cancelAnimationFrame(growing.current), []);
  // Ctrl+A over the chat takes all of it, so all of it has to be there before the browser selects.
  const partial = start > 0;
  useEffect(() => {
    if (!focused || !partial) return;
    const all = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "a" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if ((document.activeElement as HTMLElement | null)?.closest("input, textarea, dialog")) return;
      flushSync(() => setShown({ conv, from: 0 }));
    };
    document.addEventListener("keydown", all, true);
    return () => document.removeEventListener("keydown", all, true);
  }, [focused, partial, conv]);
  useLayoutEffect(() => {
    const t = el.current;
    if (!t) return;
    const h = held.current;
    held.current = null;
    if (stick.current || lastKind === "user") t.scrollTop = t.scrollHeight;
    else if (h?.row.isConnected) t.scrollTop += h.row.getBoundingClientRect().top - h.top;
    syncAway();
    if (stick.current || h) fill();
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: another chat starts at its end
  useEffect(() => {
    stick.current = true;
  }, [conv]);
  // A resize (window, divider) changes the visible height without a scroll or a render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: syncAway reads only refs and the DOM
  useEffect(() => {
    const t = el.current;
    if (!t) return;
    const ro = new ResizeObserver(syncAway);
    ro.observe(t);
    return () => ro.disconnect();
  }, []);
  // The composer subscribes after this pane's first layout pass: it asks for the current state.
  useSignal(paneKey, "askAway", () => signal(paneKey, "awayFromEnd", away.current));
  useSignal(paneKey, "scrollBottom", (how) => {
    stick.current = true;
    const t = el.current;
    if (!t) return;
    // The "jump to latest" button glides; every other caller jumps.
    if (how === "smooth") t.scrollTo({ top: t.scrollHeight, behavior: reduceMotion() ? "auto" : "smooth" });
    else t.scrollTop = t.scrollHeight;
  });
  void lastKey;

  // A new permission card takes the keyboard, but only from the focused pane and not while the
  // user types in the message box: it shows in the sidebar ("needs") instead.
  const pending = items.filter((it): it is Item & { k: "perm" } => it.k === "perm" && !it.settled);
  const newest = pending.at(-1)?.key;
  useEffect(() => {
    if (newest === undefined || !focused || !document.hasFocus()) return;
    const draft = document.activeElement as HTMLTextAreaElement | null;
    if (draft?.id === "draft" && draft.value) return;
    el.current?.querySelector<HTMLElement>(`[data-perm="${newest}"]`)?.focus({ preventScroll: true });
    stick.current = true;
  }, [newest, focused]);

  // Enter allows and Esc denies the oldest open question, but only when that cannot be mistaken
  // for typing: the card has focus, or nothing does, or the message box is empty.
  useEffect(() => {
    if (!focused || !pending.length) return;
    const onKey = (e: KeyboardEvent) => {
      const e0 = getEntry(conv);
      const it = e0?.items.find((x): x is Item & { k: "perm" } => x.k === "perm" && !x.settled);
      if (!it || (e.key !== "Enter" && e.key !== "Escape") || composing(e)) return;
      if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const focus = document.activeElement;
      if (focus instanceof HTMLInputElement) return; // the words of a refusal: the card reads its own keys
      // Enter on a focused button is that button's own click, whichever it is.
      if (e.key === "Enter" && focus instanceof HTMLButtonElement) return;
      const card = el.current?.querySelector(`[data-perm="${it.key}"]`);
      const draft = focus instanceof HTMLTextAreaElement && focus.id === "draft" ? focus : null;
      if (!(focus === document.body || card?.contains(focus) || (draft && !draft.value))) return;
      // Any open popover (model, effort, usage, project, suggestions) or dialog takes the key first.
      if (document.querySelector(".menu[data-open], dialog[open]")) return;
      e.preventDefault();
      e.stopPropagation();
      const { allow, deny } = permChoices(it);
      if (e.key === "Enter") {
        if (allow) answerPerm(paneKey, conv, it, allow.id, true);
      } else answerPerm(paneKey, conv, it, deny?.id ?? null, false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [focused, pending.length, conv, paneKey]);

  const bar = (isLast: boolean, i: number): Bar => {
    const next = rows[i + 1];
    const midTurn = Array.isArray(next) || ["tool", "think", "perm", "agents"].includes(next?.k ?? "");
    return { paneKey, busy, last: isLast, openId, midTurn };
  };
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: delegation for the code-copy buttons and links inside
    <section
      className="thread"
      id="thread"
      ref={el}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label={m("Chat")}
      // The thread is a live region: while streaming, announce once when done, not every frame.
      aria-busy={busy}
      onScroll={(e) => {
        const t = e.currentTarget;
        stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 40;
        syncAway();
        // Only on the way up: holding the view in place would stop the glide of "jump to latest".
        if (t.scrollTop < scrolled.current) fill();
        scrolled.current = t.scrollTop;
      }}
      onClick={async (e) => {
        const target = e.target as Element;
        const wrap = target.closest<HTMLButtonElement>(".code-wrap");
        if (wrap) {
          const on = wrap.getAttribute("aria-pressed") !== "true";
          wrap.setAttribute("aria-pressed", String(on));
          return wrap.closest(".code")?.classList.toggle("wrapped", on);
        }
        const copy = target.closest<HTMLButtonElement>(".code-copy");
        if (!copy) return;
        const ok = await copyText(copy.closest(".code")?.querySelector("pre")?.textContent ?? "");
        if (!ok) return toast(t.common.copyFailed);
        copy.dataset.done = "";
        setTimeout(() => delete copy.dataset.done, 1200);
      }}
    >
      {rows.slice(start).map((it, j) => {
        const i = start + j;
        if (Array.isArray(it)) return <Activity key={it[0].key} steps={it} />;
        switch (it.k) {
          case "user":
            // A bot's run opens with its instructions, the same every time: folded, the answer leads.
            // Not under the eyes of who just sent them.
            if (it.key === brief && (it.restored || !firstRun)) return <BotBrief key={it.key} text={it.text} />;
            if (isTeamPrompt(it.text)) return <BotBrief key={it.key} text={it.text} />;
            return <UserMsg key={it.key} it={it} {...bar(it.key === lastUser, i)} code={code} />;
          case "assistant":
            return (
              <Fragment key={it.key}>
                <AssistantMsg it={it} {...bar(it.key === lastAgent, i)} agent={agent} />
                {it.key === entry?.reply && entry.spin && (
                  <Spinner from={entry.spin.from} thinking={!!think && think.k === "think" && !think.done} />
                )}
              </Fragment>
            );
          case "notice":
            return (
              <div key={it.key} className="msg-notice">
                {/* A URL in a notice (Remote Control's link) is clickable; App's link handler opens it. */}
                {it.text.split(/(https?:\/\/[^\s]*[^\s.,;:)])/).map((part, i) =>
                  i % 2 ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string
                    <a key={i} href={part}>
                      {part}
                    </a>
                  ) : (
                    part
                  ),
                )}
              </div>
            );
          case "tool":
            return <ToolRow key={it.key} it={it} />;
          case "perm":
            return <PermCard key={it.key} it={it} paneKey={paneKey} conv={conv} />;
          case "agents":
            return <AgentCards key={it.key} agents={it.agents} />;
          case "think":
            return <Think key={it.key} it={it} />;
        }
        return null;
      })}
      {entry?.planned && planning && !busy && end?.k === "assistant" && end.text && !end.error && (
        <PlanGo paneKey={paneKey} />
      )}
    </section>
  );
}

/** The subagents still running, as a pill above the composer that scrolls to the first one. */
export function AgentsPill({ paneKey }: { paneKey: number }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const items = useEntry(conv, (e) => e?.items);
  const running = (items ?? []).filter((it) => it.k === "agent" && it.status === "running");
  if (!running.length) return <button className="agents-pill" type="button" hidden />;
  return (
    <button
      className="agents-pill"
      type="button"
      onClick={() => {
        document
          .querySelector(`[data-agent-card="${running[0].key}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }}
    >
      <i className="agent-mark" />
      {running.length === 1 ? t.code.agentRunning : t.code.agentsRunning({ n: running.length })}
    </button>
  );
}
