// When a bot runs and what it is told. Kept apart from the state so it can be tested.
import type { Agent } from "./agents";
import type { BotShape } from "./portrait";
import { readSchedule } from "./when";

export type Every = "hourly" | "daily" | "weekdays";
/** `hour` and `minute` are the time of day, for `daily` and `weekdays`. */
export type Slot = { every: Every; hour: number; minute?: number };
export type Bot = {
  id: string;
  name: string;
  shape: BotShape;
  agent: Agent;
  /** "" follows the agent's own default. */
  model: string;
  effort?: string | null;
  instructions: string;
  project: { path: string; name: string; git: boolean } | null;
  /** Read from the instructions; null runs only when asked. */
  slot: Slot | null;
  /** Off, the schedule waits. */
  on: boolean;
  /** Runs due before this are done with (ms): the last start, or when the schedule was set. */
  since: number;
  /** The conversation of the last run. */
  last: string | null;
  /** Its latest conversations, which show its face. */
  runs: string[];
  error?: string;
};

/** The latest time the bot should have run, up to `now`. */
export function lastSlot(b: Slot, now: number): number {
  const d = new Date(now);
  if (b.every === "hourly") return d.setMinutes(0, 0, 0);
  d.setHours(b.hour, b.minute ?? 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  if (b.every === "weekdays") while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return d.getTime();
}

/** The next time it runs by itself. */
export function nextSlot(b: Slot, now: number): number {
  const d = new Date(now);
  if (b.every === "hourly") return d.setHours(d.getHours() + 1, 0, 0, 0);
  d.setHours(b.hour, b.minute ?? 0, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  if (b.every === "weekdays") while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** One run makes up for every time missed while Facet was closed. */
export function isDue(b: Bot, now: number) {
  return b.on && !!b.slot && lastSlot(b.slot, now) > b.since;
}

/** A name for a bot that was given none: the first words of what it does. */
export function nameFrom(instructions: string) {
  const line = instructions
    .trim()
    .split("\n")[0]
    .split(/[.,:;!?](?:\s|$)/)[0];
  let words = "";
  for (const w of line.split(/\s+/).slice(0, 5)) {
    if (words && words.length + w.length > 32) break;
    words = words ? `${words} ${w}` : w.slice(0, 32);
  }
  return words && words[0].toUpperCase() + words.slice(1);
}

/** Each run is a new chat, so a bot never carries a growing context; what it keeps is the end of
 * its last answer. */
const MEMORY = 2000;
export function botPrompt(instructions: string, previous: string) {
  const last = previous.trim().slice(-MEMORY);
  const text = readSchedule(instructions).task;
  return last ? `${text}\n\nThe end of your previous run's answer, for reference:\n\n${last}` : text;
}

/** A plan window almost used up is left for the user. */
const FULL = 0.9;
export const planFull = (windows: { used: number; resetsAt?: number }[] | undefined, now: number) =>
  !!windows?.some((w) => w.used >= FULL && (!w.resetsAt || w.resetsAt * 1000 > now));
