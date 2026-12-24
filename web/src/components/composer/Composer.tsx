// The message box: text, attachments, agent and mode switches, model and usage. One per pane.
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { AGENT_NAMES, type Agent } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { composing, cx, tokenFmt } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { createMascot, type Mascot } from "../../lib/mascot";
import { placeMenu } from "../../lib/place";
import { prefs } from "../../lib/storage";
import { rankFiles, workspaceFiles } from "../../lib/workspace";
import {
  editQueue,
  fetchOfferFor,
  loadSkills,
  pickedAccount,
  type Skill,
  send,
  sendNow,
  setAgent,
  stopReply,
} from "../../state/actions";
import { sendBlock, useAgentStates, useAgents } from "../../state/agents";
import { ACCEPT, addFiles, addMention } from "../../state/attach";
import { botOf, bots } from "../../state/bots";
import { useCatalog, useEntry, usePane } from "../../state/hooks";
import { getPane, type Mode, paneAgent, setPane } from "../../state/panes";
import { signal, useSignal } from "../../state/signals";
import { useTeamState } from "../../state/team";
import { Icon } from "../Icon";
import { usePaneLook } from "../Pane";
import { usageTip, usageTotal } from "../thread/Thread";
import { AlsoAsk } from "./AlsoAsk";
import { agentItems } from "./agentItems";
import { Tray } from "./Chips";
import { ModelMenu } from "./ModelMenu";
import { PermMenu } from "./PermMenu";
import { ProjectMenu } from "./ProjectMenu";
import { CtxRing, UsageRing } from "./Rings";
import { Seg } from "./Seg";

type Suggest = { kind: "skill"; items: Skill[] } | { kind: "mention"; items: string[]; start: number };

export function Composer({ paneKey, drop }: { paneKey: number; drop: boolean }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const draft = usePane(paneKey, (p) => p.draft);
  const chatting = usePane(paneKey, (p) => p.chatting);
  const agent = usePane(paneKey, paneAgent);
  const mode = usePane(paneKey, (p) => p.mode);
  const hasTray = usePane(paneKey, (p) => p.attached.length + p.mentions.length > 0);
  const busy = useEntry(conv, (e) => e?.busy ?? false);
  const queueLen = useEntry(conv, (e) => e?.queue.length ?? 0);
  const openId = usePane(paneKey, (p) => p.openId);
  const bot = useStore(bots, (s) => botOf(s.list, openId)?.name);
  // The lead of a team with nothing going: what is typed here is the goal.
  const goal = useTeamState((s) => Object.keys(s.leads).some((id) => s.leads[id] === paneKey && !s.runs[id]));
  const making = usePane(paneKey, (p) => !!p.making);
  const states = useAgentStates();
  const accountPick = usePane(paneKey, (p) => p.accountPick);
  useCatalog((s) => s.accounts[agent]); // sendBlock and pickedAccount read it
  const blocked = useAgents((s) => sendBlock(s, agent, pickedAccount({ accountPick }, agent)));

  const box = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // ---------- Signals from the chat logic
  useSignal(paneKey, "focusDraft", () => ta.current?.focus({ preventScroll: true }));
  useSignal(paneKey, "caretEnd", () => {
    requestAnimationFrame(() => {
      const el = ta.current;
      if (el) el.setSelectionRange(el.value.length, el.value.length);
    });
  });
  const errTimer = useRef(0);
  useSignal(paneKey, "attachError", (msg) => {
    setError(String(msg));
    clearTimeout(errTimer.current);
    errTimer.current = window.setTimeout(() => setError(null), 6000);
  });

  // Replies only follow the bottom when you are already there; this brings you back (Thread says
  // when the view is away from the end).
  const [away, setAway] = useState(false);
  useSignal(paneKey, "awayFromEnd", (a) => setAway(!!a));
  useEffect(() => signal(paneKey, "askAway"), [paneKey]);

  // Each pane has its own pet, wearing the pane's look (its agent, or the pet pinned in Settings).
  const pet = useRef<Mascot | null>(null);
  const look = usePaneLook(paneKey);
  useEffect(() => {
    const p = createMascot({ px: 2 }); // small: it keeps the box company, it is not the subject
    pet.current = p;
    if (box.current) p.mount(box.current);
    return () => {
      p.destroy();
      pet.current = null;
    };
  }, []);
  useEffect(() => pet.current?.setAgent(look), [look]);
  useEffect(() => pet.current?.setReading(busy), [busy]);
  // What this pane's agent is doing, as its pet shows it.
  useSignal(paneKey, "mascotHappy", () => pet.current?.happy());
  useSignal(paneKey, "mascotError", () => pet.current?.error());
  useSignal(paneKey, "mascotWork", () => pet.current?.setWorking(true));
  useSignal(paneKey, "mascotRead", () => pet.current?.setWorking(false));

  // The agent's model list, for an agent never seen before.
  useEffect(() => {
    fetchOfferFor(paneKey, agent);
  }, [paneKey, agent]);

  // ---------- Autosize, up to 200px. Also when a chat opens: the box is shorter there, and left at the
  // home's height it shrank on the first letter typed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the height follows the text
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [draft, chatting]);

  // ---------- Suggestions: "/" lists skills, "@" lists project files (Código mode).
  const suggestSeq = useRef(0);
  const updateSuggest = async (value: string, caret: number) => {
    const seq = ++suggestSeq.current;
    const sk = /^\/(\S*)$/.exec(value);
    if (sk) {
      const list = await loadSkills();
      if (seq !== suggestSeq.current) return;
      const q = sk[1].toLowerCase();
      const rank = (a: Skill, b: Skill) =>
        Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q));
      const items = list
        .filter((s) => s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
        .sort(rank);
      setActive(0);
      return setSuggest(items.length ? { kind: "skill", items } : null);
    }
    const p = getPane(paneKey);
    const at = p?.mode === "code" && p.dir ? /(^|\s)@([^\s@]*)$/.exec(value.slice(0, caret)) : null;
    if (!at || !p) return setSuggest(null);
    const list = await workspaceFiles(p.dir);
    if (seq !== suggestSeq.current) return; // a later keystroke owns the menu
    const items = at[2] ? rankFiles(at[2], list, 30) : list.slice(0, 30);
    setActive(0);
    setSuggest(items.length ? { kind: "mention", items, start: caret - at[2].length - 1 } : null);
  };

  // Like Claude Code: the pick completes the text ("/name "), no chip. send() loads it from the text.
  const pick = (i: number) => {
    if (!suggest) return;
    const el = ta.current;
    if (suggest.kind === "skill") {
      const v = `/${suggest.items[i].name} `;
      setPane(paneKey, { draft: v });
      requestAnimationFrame(() => el?.setSelectionRange(v.length, v.length));
    } else if (el) {
      const caret = el.selectionStart;
      const v = draft.slice(0, suggest.start) + draft.slice(caret);
      setPane(paneKey, { draft: v });
      requestAnimationFrame(() => el.setSelectionRange(suggest.start, suggest.start));
      addMention(paneKey, suggest.items[i]);
    }
    setSuggest(null);
    el?.focus();
  };

  const menuRef = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the picked row scrolls into view
  useLayoutEffect(() => {
    if (suggest && menuRef.current && box.current) placeMenu(menuRef.current, box.current, 280);
    menuRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [suggest, active]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggest) {
      const n = suggest.items.length;
      if (e.key === "ArrowDown") setActive((active + 1) % n);
      else if (e.key === "ArrowUp") setActive((active - 1 + n) % n);
      else if ((e.key === "Enter" || e.key === "Tab") && !composing(e)) pick(active);
      else if (e.key === "Escape") setSuggest(null);
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && busy && !composing(e)) {
      e.preventDefault();
      sendNow(paneKey);
    } else if (e.key === "Enter" && !e.shiftKey && !composing(e)) {
      e.preventDefault();
      send(paneKey);
    } else if (e.key === "ArrowUp" && queueLen && e.currentTarget.selectionStart === 0) {
      e.preventDefault();
      editQueue(paneKey);
    }
  };

  const onPaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const d = e.clipboardData;
    // Some webviews list a pasted image only among the items, not in `files`.
    const files = [...(d?.files ?? [])];
    if (!files.length) {
      for (const item of d?.items ?? []) {
        const f = item.kind === "file" ? item.getAsFile() : null;
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      return addFiles(paneKey, files);
    }
    if (d?.getData("text/plain")) return; // plain text pastes normally
    // WebKitGTK passes no image at all: a paste with nothing in it may be a screenshot (src/clip.rs).
    e.preventDefault();
    const png = await invoke<string | null>("clipboard_image").catch(() => null);
    if (!png) return;
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
    addFiles(paneKey, [new File([bytes], `${t.app.pasted}.png`, { type: "image/png" })]);
  };

  const empty = draft.trim() === "";
  const stop = busy && empty;
  // Icons only, so the bar stays short; the name is in the tooltip and read by screen readers.
  const modeItems = [
    { value: "chat", label: <Icon id="i-chat" />, name: "Chat", tip: "Chat" },
    {
      value: "code",
      label: <Icon id="i-code" />,
      name: m("Code"),
      tip: `${m("Code")}: ${m(
        "The agent works in a folder on your computer: it reads, edits and runs commands, and asks permission first.",
      )}`,
    },
  ];

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the whole card is the input target
    <div
      className={cx("composer", (making || bot) && "no-pet", !empty && "has-text", busy && "busy", drop && "drop")}
      id="composer"
      ref={box}
      onPointerMove={() => pet.current?.activity()}
      onMouseDown={(e) => {
        // The whole card is the input target, not just the text lines.
        const target = e.target as Element;
        if (target.closest("button, .mascot, .menu, textarea, input")) return;
        e.preventDefault();
        ta.current?.focus();
      }}
    >
      <button
        type="button"
        className="icon-btn to-end"
        hidden={!away}
        aria-label={t.app.toEnd}
        data-tip={t.app.toEnd}
        onClick={() => {
          signal(paneKey, "scrollBottom", "smooth");
          ta.current?.focus({ preventScroll: true });
        }}
      >
        <Icon id="i-arrow-up" />
      </button>
      <div
        className="menu glass skill-menu"
        ref={menuRef}
        id={`suggest-${paneKey}`}
        role="listbox"
        aria-label={suggest?.kind === "mention" ? m("Project files") : "Skills"}
        data-open={suggest ? "" : undefined}
        onMouseDown={(e) => e.preventDefault()} // the draft keeps focus
      >
        {suggest?.kind === "skill" &&
          suggest.items.map((sk, i) => (
            <SuggestItem
              key={sk.name}
              id={`suggest-${paneKey}-${i}`}
              on={i === active}
              onPick={() => pick(i)}
              tip={sk.description}
            >
              <span className="skill-name">/{sk.name}</span>
            </SuggestItem>
          ))}
        {suggest?.kind === "mention" &&
          suggest.items.map((p, i) => {
            const slash = p.lastIndexOf("/");
            return (
              <SuggestItem key={p} id={`suggest-${paneKey}-${i}`} on={i === active} onPick={() => pick(i)}>
                <span className="skill-name">{p.slice(slash + 1)}</span>
                {slash >= 0 && <span className="skill-desc">{p.slice(0, slash)}</span>}
              </SuggestItem>
            );
          })}
      </div>
      <Tray paneKey={paneKey} />
      <div className="attach-error" role="alert" hidden={!error}>
        {error}
      </div>
      <input
        type="file"
        ref={file}
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          addFiles(paneKey, [...(e.target.files ?? [])]);
          e.target.value = ""; // so picking the same file again still fires `change`
        }}
      />
      {/* Fixed once the conversation starts. */}
      {!chatting && (
        <div className="composer-top">
          <Seg
            id="agents"
            label={m("Agent")}
            items={agentItems(states)}
            value={agent}
            onPick={(a) => setAgent(paneKey, a as Agent)}
          />
          <Seg
            id="mode"
            className="mode"
            label={m("Mode")}
            items={modeItems}
            value={mode}
            onPick={(v) => {
              // The user's own pick, kept for the next new conversation and the next launch.
              prefs.set("facet.mode", v);
              setPane(paneKey, { mode: v as Mode });
            }}
          />
        </div>
      )}
      <textarea
        id="draft"
        ref={ta}
        rows={1}
        // A combobox, like the palette's input: the suggestion list never takes the focus, so the
        // highlighted row is announced through aria-activedescendant instead.
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={!!suggest}
        aria-controls={`suggest-${paneKey}`}
        aria-activedescendant={suggest?.items.length ? `suggest-${paneKey}-${active}` : undefined}
        value={draft}
        placeholder={
          goal
            ? m("What should the team do?")
            : making
              ? t.bots.ask
              : bot
                ? t.bots.message({ name: bot })
                : agent === "claude"
                  ? t.app.askAnything
                  : t.app.askAgent({ agent: AGENT_NAMES[agent] })
        }
        aria-label={m("Message")}
        onChange={(e) => {
          setPane(paneKey, { draft: e.target.value });
          updateSuggest(e.target.value, e.target.selectionStart);
          pet.current?.activity();
        }}
        onKeyDown={onKey}
        onPaste={onPaste}
        onFocus={() => loadSkills()}
        onBlur={() => setSuggest(null)}
      />
      <div className="composer-bar">
        <button
          className="icon-btn"
          type="button"
          id="attach"
          aria-label={m("Attach files")}
          onClick={() => file.current?.click()}
        >
          <Icon id="i-plus" />
        </button>
        <ModelMenu paneKey={paneKey} />
        {agent === "claude" && mode === "code" && <PermMenu paneKey={paneKey} making={making} />}
        {!chatting && mode === "chat" && !making && <AlsoAsk paneKey={paneKey} />}
        <div className="bar-right">
          <CtxRing paneKey={paneKey} />
          <UsageRing paneKey={paneKey} composer={box as RefObject<HTMLDivElement>} />
          {/* While busy the button stops the reply, unless there is text: then it queues it. */}
          <button
            className="send"
            type="button"
            id="send"
            // Still clickable when blocked: the click says why.
            aria-disabled={!busy && ((empty && !hasTray) || !!blocked)}
            aria-label={stop ? t.app.stop : busy ? t.app.queue : making ? t.bots.create : t.app.send}
            data-tip={
              blocked && !busy
                ? (blocked === "missing" ? t.agents.isNotInstalled : t.agents.notConnected)({
                    name: AGENT_NAMES[agent],
                  })
                : making && !busy
                  ? t.bots.create
                  : undefined
            }
            onClick={() => (stop ? stopReply(paneKey) : send(paneKey))}
          >
            <Icon id={stop ? "i-stop" : "i-arrow-up"} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Under the box: where the agent works, and what the chat has spent. */
export function ComposerFoot({ paneKey }: { paneKey: number }) {
  const mode = usePane(paneKey, (p) => p.mode);
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const totals = useEntry(conv, (e) => e?.totals ?? null);
  return (
    <div className="composer-foot">
      {mode === "code" && <ProjectMenu paneKey={paneKey} />}
      {totals && (
        <span className="foot-usage" title={usageTip(totals)}>
          {t.app.chatTokens({ n: tokenFmt.format(usageTotal(totals, agent)) })}
        </span>
      )}
    </div>
  );
}

function SuggestItem(props: { id: string; on: boolean; onPick: () => void; tip?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      data-tip={props.tip || undefined}
      aria-description={props.tip || undefined}
      id={props.id}
      className="menu-item skill-item"
      role="option"
      // Picked with the arrows from the draft or with the mouse; Tab must not stop on each row.
      tabIndex={-1}
      aria-selected={props.on}
      onClick={props.onPick}
    >
      {props.children}
    </button>
  );
}
