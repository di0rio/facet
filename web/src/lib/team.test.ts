import { expect, test } from "bun:test";
import type { Entry, Item } from "../state/chats";
import { crewOf, parsePlan, type Role, rosterLines, type Task, taskState } from "./team";

const plan = (json: string) => `Here is the plan.\n\n\`\`\`team\n${json}\n\`\`\``;

test("a plan block becomes tasks", () => {
  const tasks = parsePlan(
    plan(
      '[{"agent":"codex","title":"Lexer","prompt":"Rewrite it"},{"agent":"gemini","title":"","prompt":"Write tests for the parser"}]',
    ),
    [{ agent: "codex" }, { agent: "gemini" }],
  );
  expect(tasks).toEqual([
    { agent: "codex", title: "Lexer", prompt: "Rewrite it" },
    // A missing title falls back to the start of the prompt, so the card is never blank.
    { agent: "gemini", title: "Write tests for the parser", prompt: "Write tests for the parser" },
  ]);
});

test("a code fence inside a prompt does not end the plan", () => {
  const prompt = "Add this:\n```ts\nconst a = 1;\n```\nand test it";
  const text = `${plan(JSON.stringify([{ agent: "codex", title: "Code", prompt }]))}\nShall I go on?`;
  expect(parsePlan(text, [{ agent: "codex" }])).toEqual([{ agent: "codex", title: "Code", prompt }]);
});

test("agents outside the team, unknown agents and empty prompts are dropped", () => {
  const tasks = parsePlan(
    plan(
      '[{"agent":"grok","title":"a","prompt":"x"},{"agent":"nobody","title":"b","prompt":"x"},{"agent":"codex","title":"c","prompt":"  "},{"agent":"codex","title":"d","prompt":"ok"}]',
    ),
    [{ agent: "codex" }],
  );
  expect(tasks.map((t) => t.title)).toEqual(["d"]);
});

test("no block, broken JSON or a non-list give no plan", () => {
  expect(parsePlan("Just text, no plan.", [{ agent: "codex" }])).toEqual([]);
  expect(parsePlan(plan("[{ not json"), [{ agent: "codex" }])).toEqual([]);
  expect(parsePlan(plan('{"agent":"codex"}'), [{ agent: "codex" }])).toEqual([]);
});

test("a long plan is cut to the most tasks a team runs at once", () => {
  const many = JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ agent: "codex", title: `t${i}`, prompt: "p" })));
  expect(parsePlan(plan(many), [{ agent: "codex" }])).toHaveLength(6);
});

const entry = (busy: boolean, items: Partial<Item>[]): Entry => ({ busy, items: items as Item[] }) as Entry;
const task: Task = { agent: "codex", title: "t", prompt: "p", key: 3 };

test("each task lands in the column its conversation says", () => {
  expect(taskState({ ...task, key: undefined }, undefined)).toBe("plan");
  // Sent, reply not started yet: already on its way, never shown as done.
  expect(taskState(task, entry(false, [{ k: "user" }]))).toBe("running");
  expect(taskState(task, entry(true, [{ k: "assistant", text: "…" }]))).toBe("running");
  expect(taskState(task, entry(true, [{ k: "perm" }]))).toBe("waiting");
  expect(taskState(task, entry(true, [{ k: "perm", settled: { label: "Allow", ok: true } }]))).toBe("running");
  expect(taskState(task, entry(false, [{ k: "assistant", text: "done" }]))).toBe("done");
  expect(taskState(task, entry(false, [{ k: "assistant", text: "", error: "limit" }]))).toBe("failed");
  // The conversation went away: the task can't finish, so it says so.
  expect(taskState(task, undefined)).toBe("failed");
});

const role = (name: string, description = "d"): Role => ({
  name,
  description,
  prompt: "p",
  source: "user",
  model: null,
});

test("a custom agent takes a task by its name, however the lead writes it", () => {
  const tasks = parsePlan(
    plan('[{"agent":" Frontend","title":"UI","prompt":"p"},{"agent":"claude","title":"x","prompt":"p"}]'),
    [{ agent: "claude", role: "frontend" }],
  );
  // Plain "claude" is not on that team, so its task is dropped like any stranger's.
  expect(tasks).toEqual([{ agent: "claude", role: "frontend", title: "UI", prompt: "p" }]);
});

test("a team keeps who is there: logged in, and known in this folder", () => {
  const t = { lead: "claude" as const, members: ["codex" as const, "gemini" as const], roles: ["frontend", "ours"] };
  const known = [role("frontend"), role("backend")];
  expect(crewOf(t, (a) => a !== "gemini", known)).toEqual([{ agent: "codex" }, { agent: "claude", role: "frontend" }]);
  expect(crewOf(t, (a) => a === "codex", known)).toEqual([{ agent: "codex" }]); // Claude logged out
  // The lead works too when it is picked as a member: a team can be one company's alone.
  expect(crewOf({ lead: "claude", members: ["claude"], roles: ["backend"] }, () => true, known)).toEqual([
    { agent: "claude" },
    { agent: "claude", role: "backend" },
  ]);
  // Saved before custom agents, or nobody left: the lead does it alone.
  expect(crewOf({ lead: "claude", members: [] }, () => true, known)).toEqual([{ agent: "claude" }]);
});

test("the lead reads what each custom agent is for, cut short", () => {
  const known = [role("sql", `Reads\n  the database ${"x".repeat(900)}`)];
  const [codex, sql] = rosterLines([{ agent: "codex" }, { agent: "claude", role: "sql" }], known);
  expect(codex).toBe("- codex: Codex");
  expect(sql).toStartWith("- sql: Reads the database x");
  expect(sql.length).toBeLessThan(320);
});
