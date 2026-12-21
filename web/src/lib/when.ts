// The schedule written in a bot's instructions ("todo dia às 9h, ...", "every weekday at 6pm").
// Read here, by these few forms, so it costs no tokens; the bot's bar shows what was understood.
import type { Every, Slot } from "./bots";

const L = "(?<![\\p{L}\\p{N}])";
const R = "(?![\\p{L}\\p{N}])";
const EVERY: [Every, string][] = [
  ["hourly", "a cada hora|de hora em hora|toda hora|every hour|hourly"],
  [
    "weekdays",
    "(?:em |nos |todos os )?dias (?:úteis|uteis)|todo dia (?:útil|util)|(?:de )?segunda a sexta(?:-feira)?|(?:every |on )?weekdays?|(?:from )?monday (?:to|through) friday",
  ],
  [
    "daily",
    "todos os dias|todo (?:santo )?dia|diariamente|toda (?:manhã|manha|tarde|noite)|every (?:day|morning|afternoon|evening|night)|daily",
  ],
];
const HALF = "(?:\\s*(?:am|pm|da (?:manhã|manha|tarde|noite)))";
// A bare number is an hour only after "às"/"at" and with nothing it could be counting ("as 3 notícias").
const TIME = [
  `(?:(?:às|as|at)\\s+)?\\d{1,2}(?::\\d{2}|h(?:\\d{2}(?:min)?)?|(?=${HALF}))${HALF}?${R}`,
  `(?:às|as|at)\\s+\\d{1,2}(?=\\s*(?:$|[,.;:!?\\n]))`,
  `(?:(?:ao|at)\\s+)?(?:meio[- ]dia|noon)${R}`,
  `(?:(?:à|a|at)\\s+)?(?:meia[- ]noite|midnight)${R}`,
].join("|");

function clock(s: string): { hour: number; minute: number } | null {
  if (/meio|noon/i.test(s)) return { hour: 12, minute: 0 };
  if (/meia|midnight/i.test(s)) return { hour: 0, minute: 0 };
  const d = /(\d{1,2})(?:[:h](\d{2}))?/i.exec(s);
  if (!d) return null;
  let hour = Number(d[1]);
  const minute = Number(d[2] ?? 0);
  if (/pm|tarde|noite/i.test(s) && hour < 12) hour += 12;
  else if (/am|manh/i.test(s) && hour === 12) hour = 0;
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

// These also name things ("daily scrum"), so alone they need a comma or the end of the line after them.
const LOOSE = /^(?:daily|hourly|weekdays?|dias (?:úteis|uteis))$/iu;

/** `task` is the text without the schedule, or the agent would try to schedule it too. What reads
 * as one but may not be ("what changes on weekdays?") is left alone: a run nobody asked for spends
 * the plan, and the bar shows that no time was understood. */
export function readSchedule(text: string): { slot: Slot | null; task: string } {
  const all = text.trim();
  const none = { slot: null, task: all };
  for (const [every, forms] of EVERY) {
    const days = `${L}(?:${forms})${R}`;
    const hit = new RegExp(`(?:${L}(?:${TIME})\\s*,?\\s*)?${days}(?:\\s*,?\\s*(?:${TIME}))?`, "iu").exec(all);
    if (!hit) continue;
    const before = all.slice(0, hit.index);
    const rest = all.slice(hit.index + hit[0].length);
    const time = new RegExp(`${L}(?:${TIME})`, "iu");
    const beside = time.exec(hit[0]);
    const written = beside ?? time.exec(all); // "me manda todo dia as notícias às 18h"
    // Two times, or a time for "every hour": a bot has one time a day, and running at another than
    // the one written would be worse than not running.
    if (new RegExp(`^\\s*(?:,|e|and|&)\\s*(?:${TIME})`, "iu").test(rest) || (every === "hourly" && beside)) return none;
    const closes = /^\s*(?:$|[.,;:!\n])/.test(rest);
    const opens = /(?:^|[.!?;\n])\s*$/.test(before) && (closes || !LOOSE.test(hit[0]));
    const apart = !!beside || opens || closes;
    if (!apart && !written) return none;
    const at = written ? clock(written[0]) : { hour: 9, minute: 0 };
    if (!at) return none; // "às 25h"
    // In the middle of a sentence it stays, or the sentence breaks.
    const task = apart ? `${before.trimEnd()} ${rest.replace(/^[\s,;:.]+/, "")}`.trim() : all;
    return { slot: { every, ...at }, task: task || all };
  }
  return none;
}
