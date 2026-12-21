// Making a bot, and changing one: a page in the first pane, where a chat would be. Only the
// instructions are asked for; everything else starts with an answer.
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { AGENT_NAMES, AGENTS, type Agent } from "../../lib/agents";
import { invoke } from "../../lib/api";
import { type Bot, type Every, nameFrom } from "../../lib/bots";
import { focusIfLost } from "../../lib/focus";
import { m, t } from "../../lib/i18n";
import { BOT_SHAPES } from "../../lib/portrait";
import { bots, closeBot, failure, isRunning, runInPane, saveBot } from "../../state/bots";
import { activeAccount, fetchOffer } from "../../state/catalog";
import { chats } from "../../state/chats";
import { useCatalog, useUi } from "../../state/hooks";
import { layout, type Project } from "../../state/panes";
import { ensureTrust } from "../../state/trust";
import { toast } from "../../state/ui";
import { Icon } from "../Icon";
import { Select } from "../settings/Controls";
import { BotFace } from "./BotFace";
import { BotPortrait } from "./BotPortrait";

const EVERY: Every[] = ["hourly", "daily", "weekdays", "manual"];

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
// A bot left half written is there when the page opens again.
let unfinished: Bot | null = null;

function Page({ start, isNew }: { start: Bot; isNew: boolean }) {
  const [b, setB] = useState(start);
  const saved = useStore(bots, (s) => s.list.find((x) => x.id === b.id));
  useStore(chats, () => saved && `${isRunning(saved)}${failure(saved)}`);
  const models = useCatalog((s) => s.models[b.agent]);
  const set = (p: Partial<Bot>) => setB((x) => ({ ...x, ...p }));
  useEffect(() => {
    // Once created it is a bot like the others, even with the page still open.
    if (isNew && !bots.getState().list.some((x) => x.id === b.id)) unfinished = b;
  }, [b, isNew]);

  const ready = !!b.instructions.trim();
  const auto = nameFrom(b.instructions) || t.bots.unnamed;
  const running = !!saved && isRunning(saved);
  const save = () => {
    if (isNew) unfinished = null;
    // Due from now on: saving at 10:00 a bot set for 9:00 must not run it at once.
    return saveBot({ ...b, name: b.name.trim() || auto, instructions: b.instructions.trim() });
  };
  const run = () => {
    if (!ready || running) return;
    runInPane(save(), 0);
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
  const problem = saved && failure(saved);

  return (
    <form
      className="bot-page"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        if (isNew) return run();
        save();
        closeBot();
      }}
    >
      <div className="bot-head">
        <BotPortrait shape={b.shape} busy={running} open size={88} within=".bot-page" />
        <div className="bot-who">
          <input
            className="bot-name"
            value={b.name}
            // What it will be called when nothing is typed: the instructions name it.
            placeholder={ready ? auto : t.bots.name}
            aria-label={t.bots.name}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => set({ name: e.target.value })}
          />
          <div className="bot-shapes" role="radiogroup" aria-label={t.bots.shape}>
            {BOT_SHAPES.map((p) => (
              <label key={p} className="bot-pick" data-tip={t.bots[p]}>
                <input
                  type="radio"
                  name="bot-shape"
                  className="sr-only"
                  aria-label={t.bots[p]}
                  checked={b.shape === p}
                  onChange={() => set({ shape: p })}
                />
                <BotFace shape={p} size={24} />
              </label>
            ))}
          </div>
        </div>
      </div>

      <label className="bot-ask">
        <span>{t.bots.instructions}</span>
        <textarea
          // biome-ignore lint/a11y/noAutofocus: the page opens to write this
          autoFocus
          rows={6}
          value={b.instructions}
          placeholder={t.bots.example}
          onChange={(e) => set({ instructions: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
        />
      </label>

      <div className="s-card">
        <div className="s-row">
          <span className="s-name">{t.bots.every}</span>
          <div className="bot-picks">
            <Select
              value={b.every}
              label={t.bots.every}
              choices={EVERY.map((v) => ({ value: v, label: t.bots[v] }))}
              onChange={(v) => set({ every: v as Every })}
            />
            {(b.every === "daily" || b.every === "weekdays") && (
              <Select
                value={String(b.hour)}
                label={t.bots.hour}
                choices={Array.from({ length: 24 }, (_, h) => ({
                  value: String(h),
                  label: `${String(h).padStart(2, "0")}:00`,
                }))}
                onChange={(v) => set({ hour: Number(v) })}
              />
            )}
          </div>
        </div>
        <div className="s-row">
          <span className="s-name">{t.bots.agent}</span>
          <div className="bot-picks">
            <Select
              value={b.agent}
              label={t.bots.agent}
              choices={AGENTS.map((a) => ({ value: a, label: AGENT_NAMES[a] }))}
              onChange={(v) => {
                set({ agent: v as Agent, model: "" });
                fetchOffer(v as Agent, activeAccount(v as Agent));
              }}
            />
            <Select value={b.model} label={t.bots.model} choices={modelChoices} onChange={(model) => set({ model })} />
          </div>
        </div>
        <div className="s-row">
          <span className="s-name">{t.bots.folderName}</span>
          <div className="bot-picks">
            {b.project && (
              <button type="button" className="btn link" onClick={() => set({ project: null })}>
                {t.common.remove}
              </button>
            )}
            <button type="button" className="btn" data-tip={b.project?.path} onClick={pick}>
              <Icon id="i-folder" />
              <span className="ws-name">{b.project?.name ?? t.bots.folder}</span>
            </button>
          </div>
        </div>
      </div>

      {problem && (
        <p className="bot-error" role="status">
          {problem}
        </p>
      )}
      <div className="bot-foot">
        <span className="bot-meta">{t.bots.onlyOpen}</span>
        <div className="bot-actions">
          {isNew ? (
            <>
              <button
                type="button"
                className="btn"
                disabled={!ready}
                onClick={() => {
                  save();
                  closeBot();
                }}
              >
                {t.bots.create}
              </button>
              <button type="submit" className="btn primary" disabled={!ready}>
                {t.bots.createRun}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" disabled={!ready || running} onClick={run}>
                {running ? t.bots.running : t.bots.run}
              </button>
              <button type="submit" className="btn primary" disabled={!ready}>
                {t.common.save}
              </button>
            </>
          )}
        </div>
      </div>
    </form>
  );
}

export function BotPage() {
  const id = useUi((s) => s.botPage);
  const [opener] = useState(() => document.activeElement);
  useEffect(() => () => focusIfLost(() => opener), [opener]);
  // Esc leaves, as in Settings: a select takes its own first, and other panes keep theirs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || layout.getState().focused !== 0) return;
      // A dialog or a bot's menu closes first; the page keeps what was typed.
      if (document.querySelector('dialog[open], [role="menu"][data-open]')) return;
      closeBot();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  if (!id) return null;
  const known = bots.getState().list.find((b) => b.id === id);
  const start = known ?? unfinished ?? blank(); // the page only reads it when it opens
  return (
    <section className="settings" aria-labelledby="bot-title">
      <div className="bot-col">
        <div className="settings-head">
          <h3 id="bot-title">{known ? t.bots.editTitle : t.bots.add}</h3>
          <button
            className="icon-btn"
            type="button"
            aria-label={m("Close")}
            data-tip={m("Close (Esc)")}
            onClick={closeBot}
          >
            <Icon id="w-close" />
          </button>
        </div>
        <Page key={id} start={start} isNew={!known} />
      </div>
    </section>
  );
}
