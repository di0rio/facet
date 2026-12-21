// Over a bot's chat: who it is, when it runs and its earlier runs. Each run is a chat of its own
// (a short context costs less), and this is where they are one thing.
import { Menu } from "@base-ui/react/menu";
import { useStore } from "zustand";
import type { Bot } from "../../lib/bots";
import { fmtWhen } from "../../lib/format";
import { t } from "../../lib/i18n";
import { openConv } from "../../state/actions";
import { botOf, bots, failure, isRunning, runInPane, when } from "../../state/bots";
import { chats } from "../../state/chats";
import { STATE_LABEL, useConvStates } from "../../state/convStates";
import { usePane, useUi } from "../../state/hooks";
import { Icon } from "../Icon";
import { BotMenu } from "./BotMenu";
import { BotPortrait } from "./BotPortrait";

function Runs({ bot, open, paneKey }: { bot: Bot; open: string; paneKey: number }) {
  const convs = useUi((s) => s.convs);
  const states = useConvStates();
  const runs = bot.runs.flatMap((id) => convs.find((c) => c.id === id) ?? []);
  const now = runs.find((c) => c.id === open);
  if (runs.length < 2) return now ? <span className="bot-meta">{fmtWhen(now.updatedAt)}</span> : null;
  return (
    <Menu.Root>
      <Menu.Trigger className="btn sm" aria-label={t.bots.runs}>
        {now ? fmtWhen(now.updatedAt) : t.bots.runs}
        <Icon id="i-chevron" className="chev" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="bu-pos" side="bottom" align="end" sideOffset={6}>
          <Menu.Popup className="menu glass conv-menu bot-runs" aria-label={t.bots.runs}>
            {runs.map((c) => (
              <Menu.Item key={c.id} className="menu-item" onClick={() => openConv(paneKey, c.id)}>
                <span className="conv-title">{fmtWhen(c.updatedAt)}</span>
                <span className="bot-meta">{STATE_LABEL[states.get(c.id) ?? ""]}</span>
                {c.id === open && <Icon id="i-check" className="tick" />}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function BotBar({ paneKey }: { paneKey: number }) {
  const openId = usePane(paneKey, (p) => p.openId);
  const bot = useStore(bots, (s) => botOf(s.list, openId));
  useStore(chats, () => bot && `${isRunning(bot)}${failure(bot)}`);
  if (!bot || !openId) return null;
  const running = isRunning(bot);
  return (
    <header className="bot-bar">
      <div className="bot-bar-in">
        <BotPortrait key={bot.id} shape={bot.shape} busy={running} size={36} within=".bot-bar" />
        <div className="bot-id">
          <span className="s-name">{bot.name}</span>
          <span className="bot-meta">{when(bot)}</span>
        </div>
        <Runs bot={bot} open={openId} paneKey={paneKey} />
        <button type="button" className="btn sm" disabled={running} onClick={() => runInPane(bot, paneKey)}>
          {running ? t.bots.running : t.bots.run}
        </button>
        <BotMenu bot={bot} paneKey={paneKey} />
      </div>
      {bot.error && (
        <div className="bot-error bot-bar-in" role="status">
          {bot.error}
        </div>
      )}
    </header>
  );
}
