// The bots at the top of the sidebar, one row each: a bot is someone to go back to, and its runs
// stay behind that row instead of filling the list of chats.
import { useStore } from "zustand";
import { cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { bots, failure, isRunning, openBot, visitBot } from "../../state/bots";
import { chats } from "../../state/chats";
import { STATE_LABEL, useConvStates } from "../../state/convStates";
import { useLayout, useUi } from "../../state/hooks";
import { Icon } from "../Icon";
import { BotFace } from "./BotFace";
import { BotMenu } from "./BotMenu";

export function BotList() {
  const list = useStore(bots, (s) => s.list);
  const query = useUi((s) => s.query);
  const page = useUi((s) => s.botPage);
  const shown = useLayout((s) => s.panes[s.focused]?.openId ?? null);
  const states = useConvStates();
  useStore(chats, () => list.map((b) => `${isRunning(b)}${!!failure(b)}`).join());
  if (query) return null; // a search looks through every chat, theirs too
  if (!list.length)
    return (
      <button
        className="nav-row bot-first"
        type="button"
        aria-expanded={!!page && !page.id}
        onClick={() => openBot(null)}
      >
        <Icon id="i-agent" />
        <span>{t.bots.add}</span>
      </button>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
    <div className="conv-group bot-list" role="group" aria-label={t.bots.title}>
      <div className="section-label bot-label">
        {t.bots.title}
        <button
          className="icon-btn"
          type="button"
          aria-label={t.bots.add}
          data-tip={t.bots.add}
          onClick={() => openBot(null)}
        >
          <Icon id="i-plus" />
        </button>
      </div>
      {list.map((b) => {
        const state =
          isRunning(b) && states.get(b.last ?? "") !== "needs" ? "running" : (states.get(b.last ?? "") ?? "");
        const label = STATE_LABEL[state] ?? (failure(b) ? t.bots.failed : "");
        const active = page ? page.id === b.id : !!shown && b.runs.includes(shown);
        return (
          <div
            key={b.id}
            className={cx("conv", active && "active")}
            data-state={state || (failure(b) ? "failed" : undefined)}
          >
            <button className="conv-main" type="button" aria-current={active || undefined} onClick={() => visitBot(b)}>
              <BotFace shape={b.shape} size={20} />
              <span className="conv-title">{b.name}</span>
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
