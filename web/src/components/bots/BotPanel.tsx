// A bot's own panel, on the right of its chat: everything about it, changed where it is read. There
// is no Save: what is typed is kept as it is typed, and the next run uses it.
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import type { Bot } from "../../lib/bots";
import { focusIfLost, paneHome } from "../../lib/focus";
import { fmtWhen } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { BOT_SHAPES } from "../../lib/portrait";
import { openConv } from "../../state/actions";
import { bots, editBot, nameChats, paneBot, removeBot, setSchedule, togglePanel } from "../../state/bots";
import { STATE_LABEL, useConvStates } from "../../state/convStates";
import { usePane, useUi } from "../../state/hooks";
import { Icon } from "../Icon";
import { BotFace } from "./BotFace";
import { Schedule } from "./Schedule";

export function BotPanel({ paneKey }: { paneKey: number }) {
  const openId = usePane(paneKey, (p) => p.openId);
  const made = usePane(paneKey, (p) => p.bot);
  const open = usePane(paneKey, (p) => p.botPanel);
  const settings = useUi((s) => s.settings) && paneKey === 0;
  const bot = useStore(bots, (s) => paneBot(s.list, { openId, bot: made }));
  if (!open || !bot || settings) return null;
  return <Panel key={bot.id} bot={bot} paneKey={paneKey} openId={openId} />;
}

function Panel({ bot, paneKey, openId }: { bot: Bot; paneKey: number; openId: string | null }) {
  const convs = useUi((s) => s.convs);
  const states = useConvStates();
  const runs = bot.runs.flatMap((id) => convs.find((c) => c.id === id) ?? []);
  // Only what a bot can live with is kept: emptied, a field shows empty and the bot keeps the last.
  const [name, setName] = useState(bot.name);
  const [text, setText] = useState(bot.instructions);
  const [asking, setAsking] = useState(false);
  useEffect(() => () => focusIfLost(() => paneHome(paneKey)), [paneKey]);
  useEffect(() => () => nameChats(bot.id), [bot.id]); // closed with Esc, the name field gets no blur

  return (
    <aside
      className="dock bot-panel"
      aria-label={t.bots.details}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        togglePanel(paneKey);
      }}
    >
      <div className="bot-panel-top">
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={bot.on}
          aria-label={t.bots.active}
          onClick={() => setSchedule(bot.id, { on: !bot.on, every: bot.every, hour: bot.hour })}
        />
        <span>{bot.on ? t.bots.active : t.bots.paused}</span>
        <button
          type="button"
          className="icon-btn"
          aria-label={m("Close")}
          data-tip={m("Close (Esc)")}
          onClick={() => togglePanel(paneKey)}
        >
          <Icon id="w-close" />
        </button>
      </div>

      <div className="bot-faces" role="radiogroup" aria-label={t.bots.face}>
        {BOT_SHAPES.map((s, i) => (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio, as in Seg
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={s === bot.shape}
            aria-label={`${t.bots.face} ${i + 1}`}
            onClick={() => editBot(bot.id, { shape: s })}
          >
            <BotFace shape={s} size={28} />
          </button>
        ))}
      </div>

      <label className="bot-field">
        {t.bots.name}
        <input
          value={name}
          maxLength={60}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setName(e.target.value);
            if (e.target.value.trim()) editBot(bot.id, { name: e.target.value.trim() });
          }}
          onBlur={() => {
            setName(bot.name);
            nameChats(bot.id);
          }}
        />
      </label>

      <label className="bot-field">
        {t.bots.brief}
        <textarea
          rows={7}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value.trim()) editBot(bot.id, { instructions: e.target.value.trim() });
          }}
          onBlur={() => !text.trim() && setText(bot.instructions)}
        />
      </label>

      <section className="bot-field" aria-label={t.bots.every}>
        {t.bots.every}
        <Schedule value={bot} onChange={(v) => setSchedule(bot.id, v)} />
      </section>

      <section className="bot-field" aria-label={t.bots.runs}>
        {t.bots.runs}
        <div>
          {runs.map((c) => (
            <button
              key={c.id}
              type="button"
              className="menu-item"
              aria-current={c.id === openId || undefined}
              onClick={() => openConv(paneKey, c.id)}
            >
              <span className="conv-title">{fmtWhen(c.updatedAt)}</span>
              <span className="bot-meta">{STATE_LABEL[states.get(c.id) ?? ""]}</span>
            </button>
          ))}
          {!runs.length && <span className="bot-meta">—</span>}
        </div>
      </section>

      {/* Deleting asks in place; leaving the button withdraws the question. */}
      <button
        type="button"
        className="btn danger bot-delete"
        onBlur={() => setAsking(false)}
        onClick={() => (asking ? removeBot(bot.id) : setAsking(true))}
      >
        {asking ? t.bots.deleteAsk : t.bots.delete}
      </button>
    </aside>
  );
}
