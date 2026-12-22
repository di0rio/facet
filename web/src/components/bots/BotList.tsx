// The bots at the top of the sidebar, one row each: a bot is someone to go back to, and its runs
// stay behind that row instead of filling the list of chats.
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import type { Bot } from "../../lib/bots";
import { cx, fmtWhen } from "../../lib/format";
import { t } from "../../lib/i18n";
import { openConv } from "../../state/actions";
import { bots, failure, isRunning, lastAnswer, latestRun, newBot, when } from "../../state/bots";
import { chats } from "../../state/chats";
import { STATE_LABEL, useConvStates } from "../../state/convStates";
import { useLayout, useUi } from "../../state/hooks";
import { layout } from "../../state/panes";
import { closeTeam } from "../../state/team";
import { Icon } from "../Icon";
import { BotFace } from "./BotFace";
import { BotMenu } from "./BotMenu";

// The team view hides the split, where the new bot's chat is.
const startBot = () => {
  closeTeam();
  newBot();
};

export function BotList() {
  const list = useStore(bots, (s) => s.list);
  const query = useUi((s) => s.query);
  const convs = useUi((s) => s.convs);
  const shown = useLayout((s) => s.panes[s.focused]?.openId ?? null);
  const made = useLayout((s) => s.panes[s.focused]?.bot);
  const states = useConvStates();
  useStore(chats, () => list.map((b) => `${isRunning(b)}${!!failure(b)}`).join());
  if (query) return null; // a search looks through every chat, theirs too
  if (!list.length)
    return (
      <button className="nav-row bot-first" type="button" onClick={startBot}>
        <Icon id="i-agent" />
        <span>{t.bots.add}</span>
      </button>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
    <div className="conv-group bot-list" role="group" aria-label={t.bots.title}>
      <div className="section-label bot-label">
        {t.bots.title}
        <button className="icon-btn" type="button" aria-label={t.bots.add} data-tip={t.bots.add} onClick={startBot}>
          <Icon id="i-plus" />
        </button>
      </div>
      {list.map((b) => {
        const state =
          isRunning(b) && states.get(b.last ?? "") !== "needs" ? "running" : (states.get(b.last ?? "") ?? "");
        const run = latestRun(b);
        const at = convs.find((c) => c.id === run)?.updatedAt;
        const label = STATE_LABEL[state] ?? (failure(b) ? t.bots.failed : "");
        const active = b.runs.includes(shown ?? "") || made === b.id;
        return (
          <div
            key={b.id}
            className={cx("conv", active && "active")}
            data-state={state || (failure(b) ? "failed" : undefined)}
          >
            <button
              className="conv-main"
              type="button"
              aria-current={active || undefined}
              disabled={!run} /* its chats were deleted: nowhere to go until it runs again */
              onClick={() => {
                if (!run) return;
                closeTeam();
                openConv(layout.getState().focused, run);
              }}
            >
              <BotFace shape={b.shape} size={32} />
              <span className="bot-id">
                <span className="bot-row">
                  <span className="conv-title">{b.name}</span>
                  {at && <time className="bot-meta">{fmtWhen(at)}</time>}
                </span>
                <Said bot={b} at={at} />
              </span>
              {label ? (
                <i className="conv-dot" role="img" data-tip={label} aria-label={label} />
              ) : (
                <i className="conv-dot" aria-hidden="true" />
              )}
            </button>
            <div className="conv-actions">
              <BotMenu bot={b} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The last thing it said, as in a list of contacts; its schedule until it says something. */
function Said({ bot, at }: { bot: Bot; at?: number }) {
  const [said, setSaid] = useState("");
  const running = isRunning(bot);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `at` moves when the chat does
  useEffect(() => {
    if (running) return;
    let stale = false;
    lastAnswer(bot.last).then((text) => {
      // The first line with words, without its Markdown marks.
      const line = text.split("\n").find((l) => /[\p{L}\p{N}]/u.test(l)) ?? "";
      if (!stale)
        setSaid(
          line
            .replace(/[*_`#>|]/g, "")
            .trim()
            .slice(0, 120),
        );
    });
    return () => {
      stale = true;
    };
  }, [bot.last, at, running]);
  const problem = failure(bot);
  return (
    <span className={cx("bot-meta", problem && "bot-error")}>
      {running ? t.bots.running : (problem ?? (bot.slot && !bot.on ? t.bots.paused : said || when(bot)))}
    </span>
  );
}
