// The schedule written in a bot's instructions ("todo dia às 9h, ...", "every weekday at 6pm").
// Read here, by these few forms, so it costs no tokens; the bot's bar shows what was understood.
import type { Every, Slot } from "./bots";

const L = "(?<![\\p{L}\\p{N}])";
const R = "(?![\\p{L}\\p{N}])";
const EVERY: [Every, string][] = [
  ["hourly", "a cada hora|de hora em hora|toda hora|every hour|hourly"],
  [
    "weekdays",
    "(?:em |nos |todos os |todo )?dias? (?:úteis|uteis|útil|util)|(?:de )?segunda a sexta(?:-feira)?|(?:every |on )?weekdays?|(?:from )?monday (?:to|through) friday",
  ],
  [
    "daily",
    "todos os dias|todo (?:santo )?dia|diariamente|toda (?:manhã|manha|tarde|noite)|every (?:day|morning|afternoon|evening|night)|daily",
  ],
];
const HALF = "(?:\\s*(?:am|pm|da (?:manhã|manha|tarde|noite)))";
// A bare number is an hour only after "às"/"at" and with nothing it could be counting ("as 3 notícias").
const TIME = [
  `(?:(?:às|as|at)\\s+)?\\d{1,2}(?::\\d{2}|h(?:\\d{2})?|(?=${HALF}))${HALF}?${R}`,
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

/** `task` is the text without the schedule, or the agent would try to schedule it too. */
export function readSchedule(text: string): { slot: Slot | null; task: string } {
  for (const [every, forms] of EVERY) {
    const f = `${L}(?:${forms})${R}`;
    const hit = new RegExp(`(?:${L}(?:${TIME})\\s*,?\\s*)?${f}(?:\\s*,?\\s*(?:${TIME}))?`, "iu").exec(text);
    if (!hit) continue;
    // Next to the days, else anywhere: "todo dia me manda as notícias às 18h".
    const time = new RegExp(`${L}(?:${TIME})`, "iu");
    const at = clock((time.exec(hit[0]) ?? time.exec(text))?.[0] ?? "") ?? { hour: 9, minute: 0 };
    const task = `${text.slice(0, hit.index).trimEnd()} ${text.slice(hit.index + hit[0].length).replace(/^[\s,;:.]+/, "")}`;
    return { slot: { every, ...at }, task: task.trim() || text.trim() };
  }
  return { slot: null, task: text.trim() };
}
