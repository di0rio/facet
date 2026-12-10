// What was typed in each conversation's composer, kept until sent: switching chats or closing the
// app (even killed) doesn't lose it. `new` is the one not yet sent anywhere.
import { prefs } from "./storage";

type DraftPane = { draft: string; openId: string | null };

const draftKey = (id: string | null) => `facet.draft.${id ?? "new"}`;
export const savedDraft = (id: string | null) => prefs.get(draftKey(id)) ?? "";

export function dropDraft(id: string) {
  try {
    localStorage.removeItem(draftKey(id));
  } catch {
    /* nothing was saved */
  }
}

/** Saves each pane's draft that changed, under the conversation it belongs to; empty removes it.
 * A pane that just switched conversation is skipped: its draft is the one being restored. */
export function saveDrafts(next: Record<number, DraftPane>, prev: Record<number, DraftPane>) {
  for (const [k, p] of Object.entries(next)) {
    const was = prev[Number(k)];
    if (!was || p.draft === was.draft || p.openId !== was.openId) continue;
    try {
      if (p.draft) localStorage.setItem(draftKey(p.openId), p.draft);
      else localStorage.removeItem(draftKey(p.openId));
    } catch {
      /* the draft just won't survive a restart */
    }
  }
}
