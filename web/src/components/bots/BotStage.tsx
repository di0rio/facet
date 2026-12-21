// Where a bot is made, changed, and waits for its first run: its face over one box, in the first
// pane. The box is the one a chat starts from, because a bot is a message sent again and again:
// who answers on top, what to say, and at the bottom when.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { Agent } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { type Bot, type Every, nameFrom, nextSlot } from "../../lib/bots";
import { focusIfLost } from "../../lib/focus";
import { composing, cx, fmtWhen } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { BOT_SHAPES, type BotShape } from "../../lib/portrait";
import { leaveFrom } from "../../lib/spring";
import { useAgentStates } from "../../state/agents";
import { bots, closeBot, failure, isRunning, openBot, runInPane, saveBot } from "../../state/bots";
import { activeAccount, fetchOffer } from "../../state/catalog";
import { chats } from "../../state/chats";
import { useCatalog, useUi } from "../../state/hooks";
import { layout, type Project } from "../../state/panes";
import { ensureTrust } from "../../state/trust";
import { toast } from "../../state/ui";
import { agentItems } from "../composer/agentItems";
import { Seg } from "../composer/Seg";
import { Icon } from "../Icon";
import { Select } from "../settings/Controls";
import { BotMenu } from "./BotMenu";
import { BotPortrait } from "./BotPortrait";

const EVERY: Every[] = ["hourly", "daily", "weekdays", "manual"];
const FACE = 96;

const blank = (): Bot => ({
  id: crypto.randomUUID(),
  name: "",
  // One nobody has yet, while there are any.
  shape: BOT_SHAPES.find((p) => !bots.getState().list.some((b) => b.shape === p)) ?? "tile",
  agent: "claude",
  model: "",
  instructions: "",
  project: null,
  every: "daily",
  hour: 9,
  on: true,
  since: 0,
  last: null,
  runs: [],
});
// What was typed and not saved is there when the page opens again: by bot, "" for a new one.
const drafts = new Map<string, Bot>();

const after = (s: BotShape) => BOT_SHAPES[(BOT_SHAPES.indexOf(s) + 1) % BOT_SHAPES.length];

function Write({ from, isNew }: { from: Bot; isNew: boolean }) {
  const [start] = useState(from);
  const [b, setB] = useState(start);
  const models = useCatalog((s) => s.models[b.agent]);
  const states = useAgentStates();
  const form = useRef<HTMLFormElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const set = (p: Partial<Bot>) => setB((x) => ({ ...x, ...p }));
  const draft = isNew ? "" : start.id;
  useEffect(() => {
    if (b !== start) drafts.set(draft, b);
  }, [b, start, draft]);
  // As tall as what is written, up to 40% of the window.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the height follows the text
  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, innerHeight * 0.4)}px`;
  }, [b.instructions]);

  const ready = !!b.instructions.trim();
  const auto = nameFrom(b.instructions) || t.bots.unnamed;
  const save = () => {
    if (!ready) return;
    // Due from now on: saving at 10:00 a bot set for 9:00 must not run it at once.
    const saved = saveBot({ ...b, name: b.name.trim() || auto, instructions: b.instructions.trim() });
    drafts.delete(draft);
    if (!isNew) return closeBot();
    leaveFrom(form.current?.querySelector(".bot-portrait") ?? null);
    openBot(saved.id);
  };
  const pick = async () => {
    try {
      const info = await invoke<Project | null>("project_pick");
      // Asked now, with the user here: a scheduled run in an untrusted folder is refused.
      if (info && (await ensureTrust(info.path))) set({ project: info });
    } catch (e) {
      toast(String(e));
    }
  };
  const modelChoices = models.map((o) => ({ value: o.value, label: o.name }));
  if (!modelChoices.some((o) => o.value === "")) modelChoices.unshift({ value: "", label: t.common.defaultModel });

  return (
    <form
      ref={form}
      className="bot-stage"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <BotPortrait
        shape={b.shape}
        open
        size={FACE}
        within=".settings"
        label={t.bots.nextFace}
        onPress={() => set({ shape: after(b.shape) })}
      />
      <input
        className="bot-name"
        value={b.name}
        // What it will be called when nothing is typed: the instructions name it.
        placeholder={ready ? auto : t.bots.name}
        aria-label={t.bots.name}
        maxLength={60}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => set({ name: e.target.value })}
      />
      {/* The whole card is the input target, as in a chat. */}
      <div
        className={cx("composer bot-box", ready && "has-text")}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          text.current?.focus();
        }}
      >
        <div className="composer-top">
          <Seg
            id="agents"
            label={m("Agent")}
            items={agentItems(states)}
            value={b.agent}
            onPick={(v) => {
              set({ agent: v as Agent, model: "" });
              fetchOffer(v as Agent, activeAccount(v as Agent));
            }}
          />
        </div>
        <textarea
          ref={text}
          // biome-ignore lint/a11y/noAutofocus: the page opens to write this
          autoFocus
          rows={3}
          value={b.instructions}
          placeholder={t.bots.ask}
          aria-label={t.bots.instructions}
          onChange={(e) => set({ instructions: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || composing(e)) return;
            e.preventDefault(); // as in a chat: Enter sends, Shift+Enter breaks the line
            save();
          }}
        />
        <div className="composer-bar">
          <Select
            value={b.every}
            label={t.bots.every}
            align="start"
            choices={EVERY.map((v) => ({ value: v, label: t.bots[v] }))}
            onChange={(v) => set({ every: v as Every })}
          />
          {(b.every === "daily" || b.every === "weekdays") && (
            <Select
              value={String(b.hour)}
              label={t.bots.hour}
              align="start"
              choices={Array.from({ length: 24 }, (_, h) => ({
                value: String(h),
                label: `${String(h).padStart(2, "0")}:00`,
              }))}
              onChange={(v) => set({ hour: Number(v) })}
            />
          )}
          <button type="button" className="fsel" data-tip={b.project?.path ?? t.bots.folderTip} onClick={pick}>
            <Icon id="i-folder" />
            <span className="fsel-label">{b.project?.name ?? t.bots.folder}</span>
          </button>
          {b.project && (
            <button
              type="button"
              className="icon-btn bot-clear"
              aria-label={t.bots.noFolder}
              data-tip={t.bots.noFolder}
              onClick={() => set({ project: null })}
            >
              <Icon id="w-close" />
            </button>
          )}
          <div className="bar-right">
            <Select value={b.model} label={t.bots.model} choices={modelChoices} onChange={(model) => set({ model })} />
            <button type="submit" className="btn primary" disabled={!ready}>
              {isNew ? t.bots.create : t.common.save}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

/** A bot with nothing to show yet: when it starts, and the way to start it now. */
function Waiting({ bot }: { bot: Bot }) {
  useStore(chats, () => `${isRunning(bot)}${failure(bot)}`);
  const running = isRunning(bot);
  const next = nextSlot(bot, Date.now());
  const problem = failure(bot);
  return (
    <div className="bot-stage">
      <BotPortrait shape={bot.shape} busy={running} open size={FACE} within=".settings" />
      <h3 id="bot-title" className="bot-name">
        {bot.name}
      </h3>
      <p className="bot-next">
        {!bot.on && bot.every !== "manual"
          ? t.bots.paused
          : next === null
            ? t.bots.manual
            : t.bots.next({ when: fmtWhen(next) })}
      </p>
      {problem && (
        <p className="bot-error" role="status">
          {problem}
        </p>
      )}
      <div className="bot-actions">
        <button
          type="button"
          className="btn primary"
          disabled={running}
          // biome-ignore lint/a11y/noAutofocus: where the page's one action is, right after creating
          autoFocus
          onClick={() => runInPane(bot, 0)}
        >
          {running ? t.bots.running : t.bots.run}
        </button>
        <BotMenu bot={bot} paneKey={0} />
      </div>
      <p className="bot-meta">{t.bots.onlyOpen}</p>
    </div>
  );
}

export function BotStage() {
  const page = useUi((s) => s.botPage);
  const bot = useStore(bots, (s) => s.list.find((b) => b.id === page?.id));
  const [opener] = useState(() => document.activeElement);
  useEffect(() => () => focusIfLost(() => opener), [opener]);
  // Esc leaves, as in Settings: a menu or a dialog closes first, and other panes keep theirs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || layout.getState().focused !== 0) return;
      if (document.querySelector('dialog[open], [role="menu"][data-open], [role="listbox"][data-open]')) return;
      closeBot();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  if (!page) return null;
  return (
    <section className="settings bot-view" aria-label={bot?.name ?? t.bots.add}>
      <button
        className="icon-btn bot-close"
        type="button"
        aria-label={m("Close")}
        data-tip={m("Close (Esc)")}
        onClick={closeBot}
      >
        <Icon id="w-close" />
      </button>
      {bot && !page.edit ? (
        <Waiting key={bot.id} bot={bot} />
      ) : (
        <Write key={bot?.id ?? "new"} from={drafts.get(bot?.id ?? "") ?? bot ?? blank()} isNew={!bot} />
      )}
    </section>
  );
}
