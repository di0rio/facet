// Over a bot's chat: who it is. Its face and name open its panel.
import { useStore } from "zustand";
import { backendError } from "../../lib/errors";
import { cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { bots, failure, isRunning, paneBot, runInPane, togglePanel, when } from "../../state/bots";
import { chats } from "../../state/chats";
import { usePane } from "../../state/hooks";
import { BotPortrait } from "./BotPortrait";

export function BotBar({ paneKey }: { paneKey: number }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const openId = usePane(paneKey, (p) => p.openId);
  const made = usePane(paneKey, (p) => p.bot);
  const panel = usePane(paneKey, (p) => p.botPanel);
  const bot = useStore(bots, (s) => paneBot(s.list, { openId, bot: made }));
  useStore(chats, () => bot && `${isRunning(bot)}${failure(bot)}`);
  if (!bot) return null;
  const running = isRunning(bot);
  return (
    <header className="bot-bar">
      <div className="bot-bar-in">
        <BotPortrait
          key={conv}
          shape={bot.shape}
          busy={running}
          size={40}
          arrives
          within=".bot-bar"
          label={t.bots.details}
          onPress={() => togglePanel(paneKey)}
        />
        <button type="button" className="bot-id" aria-expanded={panel} onClick={() => togglePanel(paneKey)}>
          <span className="s-name">{bot.name}</span>
          <span className={cx("bot-meta", bot.error && "bot-error")}>
            {bot.error ? backendError(bot.error) : when(bot)}
          </span>
        </button>
        <button type="button" className="btn sm" disabled={running} onClick={() => runInPane(bot, paneKey)}>
          {running ? t.bots.running : t.bots.run}
        </button>
      </div>
    </header>
  );
}
