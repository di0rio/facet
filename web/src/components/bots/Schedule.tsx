// When a bot runs. Every choice is in sight and takes one click: how often on top, the hour below.
// Shown in the bot's panel, and over the clock in a new chat's box, which makes the message about
// to be sent a bot.
import { type KeyboardEvent, useState } from "react";
import { type Every, nextSlot, type Slot } from "../../lib/bots";
import { fmtWhen } from "../../lib/format";
import { t } from "../../lib/i18n";
import { armBot, disarmBot, when } from "../../state/bots";
import { usePane } from "../../state/hooks";
import { signal } from "../../state/signals";
import { Pop } from "../composer/Pop";
import { Seg } from "../composer/Seg";
import { Icon } from "../Icon";

const EVERY: Every[] = ["hourly", "daily", "weekdays"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const COLS = 6;

export function Schedule({
  value,
  off,
  onChange,
  onDone,
}: {
  /** The hour stays known while off, to come back to. */
  value: Slot & { on: boolean };
  /** The label of the choice to not repeat, where there is one. */
  off?: string;
  onChange: (v: Slot & { on: boolean }) => void;
  onDone?: () => void;
}) {
  const known = value.on || !off; // paused, a bot still has its schedule
  const timed = known && value.every !== "hourly";
  const next = nextSlot(value, Date.now());
  const on = off ? true : value.on;
  // An hour is a whole answer by itself: with no days chosen yet it means every day.
  const at = (hour: number) => onChange({ on, every: timed ? value.every : "daily", hour });
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS }[e.key];
    if (!step) return;
    e.preventDefault();
    const h = (value.hour + step + 24) % 24;
    at(h);
    e.currentTarget.querySelector<HTMLElement>(`[data-hour="${h}"]`)?.focus();
  };
  return (
    <>
      <Seg
        id="every"
        label={t.bots.every}
        items={[
          ...(off ? [{ value: "off", label: off }] : []),
          ...EVERY.map((v) => ({ value: v as string, label: t.bots[v] as string })),
        ]}
        value={known ? value.every : "off"}
        onPick={(v) => onChange(v === "off" ? { ...value, on: false } : { ...value, on, every: v as Every })}
      />
      <div className="sched-hours" role="radiogroup" aria-label={t.bots.hour} onKeyDown={onKey}>
        {HOURS.map((h) => (
          // biome-ignore lint/a11y/useSemanticElements: a styled radio, as in Seg
          <button
            key={h}
            type="button"
            role="radio"
            data-hour={h}
            aria-checked={timed && value.hour === h}
            tabIndex={value.hour === h ? 0 : -1}
            onClick={(e) => {
              at(h);
              // The last thing to choose, with the mouse; the keyboard may still be moving about.
              if (e.detail) onDone?.();
            }}
          >
            {`${String(h).padStart(2, "0")}:00`}
          </button>
        ))}
      </div>
      <p className="bot-meta">
        {t.bots.next({ when: next === null ? "—" : fmtWhen(next) })}
        <br />
        {t.bots.onlyOpen}
      </p>
    </>
  );
}

/** The clock in a new chat's box. */
export function Repeat({ paneKey }: { paneKey: number }) {
  const draft = usePane(paneKey, (p) => p.repeat);
  const [open, setOpen] = useState(false);
  const close = (o: boolean) => {
    setOpen(o);
    if (!o) signal(paneKey, "focusDraft"); // what is left is to write it
  };
  return (
    <Pop
      paneKey={paneKey}
      open={open}
      setOpen={close}
      label={t.bots.every}
      className="sched"
      align="start"
      trigger={
        <button
          type="button"
          className={draft ? "fsel" : "icon-btn"}
          aria-label={draft ? `${t.bots.every}: ${when({ ...draft, on: true })}` : t.bots.repeat}
          data-tip={draft ? undefined : t.bots.repeat}
        >
          <Icon id="i-clock" />
          {draft && <span className="fsel-label">{when({ ...draft, on: true })}</span>}
        </button>
      }
    >
      <Schedule
        value={{ every: draft?.every ?? "daily", hour: draft?.hour ?? 9, on: !!draft }}
        off={t.bots.once}
        onChange={({ on, every, hour }) => (on ? armBot(paneKey, { every, hour }) : disarmBot(paneKey))}
        onDone={() => close(false)}
      />
    </Pop>
  );
}
