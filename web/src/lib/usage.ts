// Reading a plan's limits, apart from how they are drawn.
import type { Window } from "../state/catalog";
import { m } from "./i18n";

const LENGTH: Record<string, number> = { "5h": 5 * 3600, "7d": 7 * 86400 };

/** How much of the window has gone by, 0 to 1, when its length and its end are both known. */
export function elapsed(w: Window, now = Date.now() / 1000) {
  const length = LENGTH[w.name];
  if (!length || !w.resetsAt) return undefined;
  const passed = 1 - (w.resetsAt - now) / length;
  return passed > 0 && passed < 1 ? passed : undefined;
}

/** A tip in the user's language. Claude writes them in English with numbers inside ("up to 5 at once"), so
 * they are looked up without the numbers; one we do not know stays as it came. */
export function tipText(text: string, translate: (en: string) => string = m) {
  const numbers = text.match(/\d+k?/g) ?? [];
  let i = 0;
  return translate(text.replace(/\d+k?/g, "#")).replace(/#/g, () => numbers[i++] ?? "#");
}
