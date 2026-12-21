// Settings → Bots: the list and the form of each one (state/bots.ts runs them).
import { useState } from "react";
import { useStore } from "zustand";
import { AGENT_NAMES, AGENTS, type Agent } from "../../lib/agents";
import { invoke } from "../../lib/api";
import type { Bot, Every } from "../../lib/bots";
import { t } from "../../lib/i18n";
import { BOT_SHAPES } from "../../lib/portrait";
import { openConv } from "../../state/actions";
import { bots, failure, isRunning, needsUser, putBot, removeBot, runBot, saveBot } from "../../state/bots";
import { activeAccount, fetchOffer } from "../../state/catalog";
import { chats } from "../../state/chats";
import { useCatalog } from "../../state/hooks";
import type { Project } from "../../state/panes";
import { ensureTrust } from "../../state/trust";
import { toast } from "../../state/ui";
import { BotFace } from "../BotFace";
import { BotPortrait } from "../BotPortrait";
import { Icon } from "../Icon";
import { Select } from "./Controls";

const EVERY: Every[] = ["manual", "hourly", "daily", "weekdays"];
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
const when = (b: Bot) =>
  b.every === "daily" || b.every === "weekdays" ? `${t.bots[b.every]}, ${hourLabel(b.hour)}` : t.bots[b.every];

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

function Form({ bot, onClose }: { bot: Bot; onClose: () => void }) {
  const [b, setB] = useState(bot);
  const models = useCatalog((s) => s.models[b.agent]);
  const set = (p: Partial<Bot>) => setB((x) => ({ ...x, ...p }));
  const ready = !!b.name.trim() && !!b.instructions.trim();
  const pick = async () => {
    try {
      const info = await invoke<Project | null>("project_pick");
      // Asked now, with the user here: a scheduled run in an untrusted folder is refused.
      if (info && (await ensureTrust(info.path))) set({ project: info });
    } catch (e) {
      toast(String(e));
    }
  };
  return (
    <form
      className="bot-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        // Due from now on: saving at 10:00 a bot set for 9:00 must not run it at once.
        saveBot({ ...b, name: b.name.trim() });
        onClose();
      }}
      onKeyDown={(e) => {
        // React also sends here the Esc that closes a select, whose list lives outside the form.
        if (e.key !== "Escape" || !e.currentTarget.contains(e.target as Node)) return;
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation(); // Settings closes on Esc from the document
        onClose();
      }}
    >
      <div className="bot-head">
        <BotPortrait shape={b.shape} open size={96} within=".bot-form" />
        <div className="bot-who">
          <input
            // biome-ignore lint/a11y/noAutofocus: opened by the click on "New bot" or "Edit"
            autoFocus
            value={b.name}
            placeholder={t.bots.name}
            aria-label={t.bots.name}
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
                <BotFace shape={p} size={32} />
              </label>
            ))}
          </div>
        </div>
      </div>
      <textarea
        rows={5}
        value={b.instructions}
        placeholder={t.bots.instructions}
        aria-label={t.bots.instructions}
        onChange={(e) => set({ instructions: e.target.value })}
      />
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
        <Select
          value={b.model}
          label={t.bots.model}
          choices={
            models.some((o) => o.value === "")
              ? models.map((o) => ({ value: o.value, label: o.name }))
              : [{ value: "", label: t.common.defaultModel }, ...models.map((o) => ({ value: o.value, label: o.name }))]
          }
          onChange={(model) => set({ model })}
        />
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
            choices={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: hourLabel(h) }))}
            onChange={(v) => set({ hour: Number(v) })}
          />
        )}
        <button type="button" className="btn" data-tip={b.project?.path} onClick={pick}>
          <Icon id="i-folder" />
          {b.project?.name ?? t.bots.folder}
        </button>
        {b.project && (
          <button type="button" className="btn link" onClick={() => set({ project: null })}>
            {t.bots.noFolder}
          </button>
        )}
      </div>
      <div className="bot-actions">
        <button type="button" className="btn" onClick={onClose}>
          {t.common.cancel}
        </button>
        <button type="submit" className="btn primary" disabled={!ready}>
          {t.common.save}
        </button>
      </div>
    </form>
  );
}

export function Bots() {
  const list = useStore(bots, (s) => s.list);
  // Redraws when a run starts, ends or stops at a question.
  useStore(chats, () => list.map((b) => `${isRunning(b)}${needsUser(b)}${failure(b)}`).join());
  const [editing, setEditing] = useState<Bot | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const close = () => setEditing(null);
  return (
    <>
      {list.length > 0 && (
        <div className="s-card">
          {list.map((b) =>
            editing?.id === b.id ? (
              <Form key={b.id} bot={b} onClose={close} />
            ) : (
              <div className="s-row bot-row" key={b.id}>
                <BotPortrait shape={b.shape} busy={isRunning(b)} within=".bot-row" />
                <div className="bot-id">
                  <span className="s-name">{b.name}</span>
                  <span className="bot-meta">
                    {[AGENT_NAMES[b.agent], b.on ? when(b) : t.bots.paused, b.project?.name]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {needsUser(b) && <span className="bot-error">{t.bots.needs}</span>}
                  {failure(b) && (
                    <span className="bot-error" role="status">
                      {failure(b)}
                    </span>
                  )}
                </div>
                {asking === b.id ? (
                  <div className="bot-actions">
                    <button type="button" className="btn sm" onClick={() => setAsking(null)}>
                      {t.common.cancel}
                    </button>
                    <button type="button" className="btn sm danger" onClick={() => removeBot(b.id)}>
                      {t.common.delete}
                    </button>
                  </div>
                ) : (
                  <div className="bot-actions bot-slots">
                    {/* Every row has the same slots, empty or not, so the buttons line up. */}
                    {b.last ? (
                      <button type="button" className="btn sm" onClick={() => b.last && openConv(0, b.last)}>
                        {t.bots.open}
                      </button>
                    ) : (
                      <span />
                    )}
                    <button type="button" className="btn sm" disabled={isRunning(b)} onClick={() => runBot(b)}>
                      {isRunning(b) ? t.bots.running : t.bots.run}
                    </button>
                    {b.every === "manual" ? (
                      <span />
                    ) : (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => putBot({ ...b, on: !b.on, since: Date.now(), error: undefined })}
                      >
                        {b.on ? t.bots.pause : t.bots.resume}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t.common.edit}
                      data-tip={t.common.edit}
                      onClick={() => setEditing(b)}
                    >
                      <Icon id="i-edit" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t.common.delete}
                      data-tip={t.common.delete}
                      onClick={() => setAsking(b.id)}
                    >
                      <Icon id="i-trash" />
                    </button>
                  </div>
                )}
              </div>
            ),
          )}
        </div>
      )}
      {editing && !list.some((b) => b.id === editing.id) ? (
        <Form bot={editing} onClose={close} />
      ) : (
        <div className="bot-new">
          <button type="button" className="btn" onClick={() => setEditing(blank())}>
            <Icon id="i-plus" />
            {t.bots.add}
          </button>
          <span className="bot-meta">{t.bots.onlyOpen}</span>
        </div>
      )}
    </>
  );
}
