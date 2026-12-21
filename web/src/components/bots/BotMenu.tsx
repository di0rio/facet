// What can be done to a bot, the same in its sidebar row and in its chat's bar.
import { Menu } from "@base-ui/react/menu";
import { useState } from "react";
import type { Bot } from "../../lib/bots";
import { t } from "../../lib/i18n";
import { isRunning, openBot, pauseBot, removeBot, runInPane } from "../../state/bots";
import { layout } from "../../state/panes";
import { Icon } from "../Icon";

export function BotMenu({ bot, paneKey }: { bot: Bot; paneKey?: number }) {
  // Deleting asks in place: the item turns into the question, and closing the menu withdraws it.
  const [asking, setAsking] = useState(false);
  return (
    <Menu.Root onOpenChange={(open) => !open && setAsking(false)}>
      <Menu.Trigger className="icon-btn" aria-label={t.bots.actions({ name: bot.name })} data-tip={t.bots.more}>
        <Icon id="i-more" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="bu-pos" side="bottom" align="end" sideOffset={6}>
          <Menu.Popup className="menu glass conv-menu">
            <Menu.Item
              className="menu-item"
              disabled={isRunning(bot)}
              onClick={() => runInPane(bot, paneKey ?? layout.getState().focused)}
            >
              <Icon id="i-refresh" />
              {t.bots.run}
            </Menu.Item>
            {bot.every !== "manual" && (
              <Menu.Item className="menu-item" onClick={() => pauseBot(bot)}>
                <Icon id="i-stop" />
                {bot.on ? t.bots.pause : t.bots.resume}
              </Menu.Item>
            )}
            <Menu.Item className="menu-item" onClick={() => openBot(bot.id, true)}>
              <Icon id="i-edit" />
              {t.common.edit}
            </Menu.Item>
            <Menu.Separator className="menu-sep" />
            <Menu.Item
              className="menu-item"
              closeOnClick={asking}
              onClick={() => (asking ? removeBot(bot.id) : setAsking(true))}
            >
              <Icon id="i-trash" />
              <span className={asking ? "bot-error" : undefined}>{asking ? t.bots.deleteAsk : t.common.delete}</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
