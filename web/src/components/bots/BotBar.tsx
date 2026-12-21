// Over a bot's chat: who it is. The same bar is there while the bot is being made (then its face and
// name are chosen in it) and once it runs (then they open its panel), so nothing changes place.
import { useStore } from "zustand";
import { cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { BOT_SHAPES, type BotShape } from "../../lib/portrait";
import { readSchedule } from "../../lib/when";
import { bots, failure, isRunning, paneBot, runInPane, togglePanel, when } from "../../state/bots";
import { chats } from "../../state/chats";
import { usePane } from "../../state/hooks";
import { setPane } from "../../state/panes";
import { signal } from "../../state/signals";
import { Icon } from "../Icon";
import { BotPortrait } from "./BotPortrait";

const after = (s: BotShape) => BOT_SHAPES[(BOT_SHAPES.indexOf(s) + 1) % BOT_SHAPES.length];

export function BotBar({ paneKey }: { paneKey: number }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const draft = usePane(paneKey, (p) => p.making);
  const slot = usePane(paneKey, (p) => (p.making ? when({ slot: readSchedule(p.draft).slot, on: true }) : ""));
  const openId = usePane(paneKey, (p) => p.openId);
  const made = usePane(paneKey, (p) => p.bot);
  const panel = usePane(paneKey, (p) => p.botPanel);
  const bot = useStore(bots, (s) => paneBot(s.list, { openId, bot: made }));
  useStore(chats, () => bot && `${isRunning(bot)}${failure(bot)}`);
  const shape = bot?.shape ?? draft?.shape;
  if (!shape) return null;
  const running = !!bot && isRunning(bot);
  const redraft = (p: Partial<NonNullable<typeof draft>>) => draft && setPane(paneKey, { making: { ...draft, ...p } });
  return (
    <header className="bot-bar">
      <div className="bot-bar-in">
        <BotPortrait
          key={conv}
          shape={shape}
          busy={running}
          size={36}
          within=".bot-bar"
          label={bot ? t.bots.details : t.bots.nextFace}
          onPress={() => (bot ? togglePanel(paneKey) : redraft({ shape: after(shape) }))}
        />
        {bot ? (
          <button type="button" className="bot-id" aria-expanded={panel} onClick={() => togglePanel(paneKey)}>
            <span className="s-name">{bot.name}</span>
            <span className={cx("bot-meta", bot.error && "bot-error")}>{bot.error ?? when(bot)}</span>
          </button>
        ) : (
          <div className="bot-id">
            <input
              className="bot-name"
              value={draft?.name ?? ""}
              placeholder={t.bots.add}
              aria-label={t.bots.name}
              maxLength={60}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => redraft({ name: e.target.value })}
              onKeyDown={(e) => e.key === "Enter" && signal(paneKey, "focusDraft")}
            />
            {/* What was understood from the text, as it is typed. */}
            <span className="bot-meta">{slot}</span>
          </div>
        )}
        {bot ? (
          <button type="button" className="btn sm" disabled={running} onClick={() => runInPane(bot, paneKey)}>
            {running ? t.bots.running : t.bots.run}
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn"
            aria-label={t.bots.notBot}
            data-tip={t.bots.notBot}
            onClick={() => {
              setPane(paneKey, { making: null });
              signal(paneKey, "focusDraft");
            }}
          >
            <Icon id="w-close" />
          </button>
        )}
      </div>
    </header>
  );
}
