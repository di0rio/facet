// "New bot": the bot over the box a chat starts from. Its pieces drift until it is told what to do;
// then they come together, and under it is what it understood: its name and when it runs.
import { nameFrom } from "../../lib/bots";
import { t } from "../../lib/i18n";
import { BOT_SHAPES, type BotShape } from "../../lib/portrait";
import { readSchedule } from "../../lib/when";
import { when } from "../../state/bots";
import { usePane } from "../../state/hooks";
import { setPane } from "../../state/panes";
import { signal } from "../../state/signals";
import { BotPortrait } from "./BotPortrait";

export const nextShape = (s: BotShape) => BOT_SHAPES[(BOT_SHAPES.indexOf(s) + 1) % BOT_SHAPES.length];

export function BotHero({ paneKey }: { paneKey: number }) {
  const making = usePane(paneKey, (p) => p.making);
  const draft = usePane(paneKey, (p) => p.draft);
  if (!making) return null;
  const { slot, task } = readSchedule(draft);
  return (
    <div className="bot-hero">
      <BotPortrait
        shape={making.shape}
        open
        asleep={!task}
        nod={draft.length}
        size={128}
        within=".main"
        label={t.bots.nextFace}
        onPress={(e) => {
          setPane(paneKey, { making: { shape: nextShape(making.shape) } });
          if (e.detail) signal(paneKey, "focusDraft"); // with the keyboard, it may be pressed again
        }}
      />
      <strong data-empty={task ? undefined : ""}>{nameFrom(task) || t.bots.add}</strong>
      <span className="bot-meta">{task && when({ slot, on: true })}</span>
    </div>
  );
}
