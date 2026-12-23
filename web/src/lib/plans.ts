// The chats in plan mode, and whether their last reply is a plan. Kept across launches: a chat that
// came back out of it would edit files on the next message.
import { prefs } from "./storage";

const KEY = "facet.planChats";
export const plans = () => prefs.json<Record<string, boolean>>(KEY, {});

export function savePlan(id: string, planning: boolean, planned: boolean) {
  const { [id]: old, ...rest } = plans();
  if (planning ? old === planned : old === undefined) return;
  prefs.set(KEY, JSON.stringify(planning ? { ...rest, [id]: planned } : rest));
}
