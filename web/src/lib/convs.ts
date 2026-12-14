// How the sidebar splits the conversation list: pinned on top, archived in their own group.
import type { Conv } from "../state/ui";

export function splitConvs(convs: Conv[], query: string) {
  // A search shows archived chats where they would be; otherwise they wait in their own group.
  const archived = query ? [] : convs.filter((c) => c.archived);
  const live = query ? convs : convs.filter((c) => !c.archived);
  return { pinned: live.filter((c) => c.pinned), rest: live.filter((c) => !c.pinned), archived };
}
