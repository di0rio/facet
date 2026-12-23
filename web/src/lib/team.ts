// A team's plan and board, apart from the store so they can be tested (state/team.ts runs them).

import type { Entry } from "../state/chats";
import { AGENT_NAMES, type Agent } from "./agents";

/** Who can take a task: an agent, or Claude as one of its custom agents (`role`, by name). */
export type Member = { agent: Agent; role?: string };
export type Task = Member & { title: string; prompt: string; key?: number; conv?: number };
/** What the lead calls it in the plan. */
export const memberName = (m: Member) => m.role ?? m.agent;

/** What the user writes of a custom Claude agent; `model` null is the one picked in the chat. */
export type Draft = { name: string; description: string; prompt: string; model: string | null };
/** One of them, as src/roles.rs lists it: for every folder, or only the project's. */
export type Role = Draft & { source: "user" | "project" };
/** The members a lead can count on now: agents logged in, and custom ones that exist for the folder.
 * The lead only plans and reviews, unless it is a member too or there is nobody else. */
export function crewOf(
  t: { lead: Agent; members: Agent[]; roles?: string[] },
  ready: (a: Agent) => boolean,
  known: Role[],
): Member[] {
  const agents: Member[] = t.members.filter(ready).map((agent) => ({ agent }));
  const roles: Member[] = ready("claude")
    ? known.filter((r) => t.roles?.includes(r.name)).map((r) => ({ agent: "claude", role: r.name }))
    : [];
  const all = [...agents, ...roles];
  return all.length ? all : [{ agent: t.lead }];
}

/** One line per member for the lead, saying what each custom agent is for. */
export const rosterLines = (members: Member[], known: Role[]) =>
  members.map((m) => {
    if (!m.role) return `- ${m.agent}: ${AGENT_NAMES[m.agent]}`;
    // The user's own descriptions can be a page long; the lead only picks from them.
    const what =
      known
        .find((r) => r.name === m.role)
        ?.description.replace(/\s+/g, " ")
        .slice(0, 300) ?? "";
    return `- ${m.role}: ${what}`;
  });
export type TaskState = "plan" | "running" | "waiting" | "done" | "failed";

export const MAX_TASKS = 6;

/** What Facet writes to the lead around the goal and the reports: shown folded in its chat. */
export const PLAN_OPENING = "You lead a team of AI agents.";
export const REVIEW_OPENING = "The team finished.";
export const isTeamPrompt = (text: string) => text.startsWith(PLAN_OPENING) || text.startsWith(REVIEW_OPENING);

/** The ```team block of a reply, checked: unknown members and empty tasks are dropped. */
export function parsePlan(text: string, allowed: Member[]): Task[] {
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
  const who = (name: unknown) =>
    allowed.find((m) => typeof name === "string" && memberName(m).toLowerCase() === name.trim().toLowerCase());
  return raw
    .flatMap((t): Task[] => {
      const member = who(t?.agent);
      if (!member || typeof t.title !== "string" || typeof t.prompt !== "string" || !t.prompt.trim()) return [];
      return [{ ...member, title: t.title.trim() || t.prompt.slice(0, 60), prompt: t.prompt }];
    })
    .slice(0, MAX_TASKS);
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
