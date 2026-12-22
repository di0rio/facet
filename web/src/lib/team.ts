// A team's plan and board, apart from the store so they can be tested (state/team.ts runs them).

import type { Entry } from "../state/chats";
import { type Agent, isAgent } from "./agents";

export type Task = { agent: Agent; title: string; prompt: string; key?: number; conv?: number };
export type TaskState = "plan" | "running" | "waiting" | "done" | "failed";

export const MAX_TASKS = 6;

/** What Facet writes to the lead around the goal and the reports: shown folded in its chat. */
export const PLAN_OPENING = "You lead a team of AI agents.";
export const REVIEW_OPENING = "The team finished.";
export const isTeamPrompt = (text: string) => text.startsWith(PLAN_OPENING) || text.startsWith(REVIEW_OPENING);

/** The ```team block of a reply, checked: unknown agents and empty tasks are dropped. */
export function parsePlan(text: string, allowed: Agent[]): Task[] {
  // Closed by a fence alone on its line: a task's prompt may carry code fences of its own.
  const block = /```team\s*\n([\s\S]*?)\n[ \t]*```[ \t]*(?:\r?\n|$)/.exec(text)?.[1];
  if (!block) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(block);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (t): t is Task =>
        t &&
        isAgent(t.agent) &&
        allowed.includes(t.agent) &&
        typeof t.title === "string" &&
        typeof t.prompt === "string" &&
        t.prompt.trim() !== "",
    )
    .slice(0, MAX_TASKS)
    .map(({ agent, title, prompt }) => ({ agent, title: title.trim() || prompt.slice(0, 60), prompt }));
}

/** Where a task is, read from its conversation. */
export function taskState(t: Task, e: Entry | undefined): TaskState {
  if (t.key === undefined) return "plan";
  if (!e) return "failed";
  if (e.items.some((it) => it.k === "perm" && !it.settled)) return "waiting";
  const last = e.items.findLast((it) => it.k === "assistant");
  // Before its first reply starts (just made, send in flight) the task is already on its way.
  if (e.busy || !last) return "running";
  return last.k === "assistant" && last.error ? "failed" : "done";
}
