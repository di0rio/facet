import { useMemo } from "react";
import { useStore } from "zustand";
import { t } from "../lib/i18n";
import { chats } from "./chats";
import { useLayout, useUi } from "./hooks";

export const STATE_LABEL: Record<string, string> = {
  running: t.app.replying,
  unread: t.app.replyReady,
  needs: t.app.needsPermission,
};

/** What every conversation is doing, for the sidebar's dots and the home's list: a running turn, a question, an unread reply.
 * Read as strings, not as the stores' objects: every keystroke rewrites the panes and every
 * streamed frame the chats, and the whole list re-rendered on each (4 ms a key with 20 chats). Now
 * it renders only when a dot actually changes. */
export function useConvStates() {
  const shown = useLayout((s) =>
    Object.values(s.panes)
      .map((p) => p.conv)
      .join(","),
  );
  const openIds = useLayout((s) =>
    Object.values(s.panes)
      .map((p) => p.openId)
      .join(","),
  );
  const marked = useUi((s) => s.markedUnread);
  const states = useStore(chats, (s) => {
    const open = new Set(shown.split(",").map(Number));
    let out = "";
    for (const e of Object.values(s.entries)) {
      if (!e.id) continue;
      const needs = e.items.some((it) => it.k === "perm" && !it.settled);
      // Background subagents keep working after the turn ends.
      const running = e.busy || e.items.some((it) => it.k === "agent" && it.status === "running");
      const state = needs ? "needs" : running ? "running" : !open.has(e.conv) && e.unread ? "unread" : "";
      if (state) out += `${e.id}=${state};`;
    }
    return out;
  });
  return useMemo(() => {
    const map = new Map(
      states
        .split(";")
        .filter(Boolean)
        .map((kv) => kv.split("=") as [string, string]),
    );
    // A hand-made mark only shows while the chat is not on screen, like a real unread reply.
    const onScreen = new Set(openIds.split(","));
    for (const id of marked) if (!map.has(id) && !onScreen.has(id)) map.set(id, "unread");
    return map;
  }, [states, marked, openIds]);
}
