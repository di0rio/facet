// How much of a conversation is drawn when it opens. Rows are told apart by their item key, which only
// grows, so what the user already sees stays while new rows come in at the end.

/** Rows drawn at first: about a screen and a half of a normal chat. */
export const TAIL = 8;
/** Older rows added per frame. Small: each costs WebKitGTK about 2 ms. */
export const STEP = 4;

/** The key of the first row to draw, or 0 for all of them. `turn`: where the running turn starts, or
 * -1; it is always there, since its questions and subagents are reached from outside the thread. */
export function firstShown(keys: number[], turn: number): number {
  const at = keys.length - TAIL;
  const i = turn < 0 ? at : Math.min(at, turn);
  return i > 0 ? keys[i] : 0;
}
