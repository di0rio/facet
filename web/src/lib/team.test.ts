import { expect, test } from "bun:test";
import type { Entry, Item } from "../state/chats";
import { parsePlan, type Task, taskState } from "./team";

const plan = (json: string) => `Here is the plan.\n\n\`\`\`team\n${json}\n\`\`\``;

test("a plan block becomes tasks", () => {
  const tasks = parsePlan(
    plan(
      '[{"agent":"codex","title":"Lexer","prompt":"Rewrite it"},{"agent":"gemini","title":"","prompt":"Write tests for the parser"}]',
    ),
    ["codex", "gemini"],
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
  expect(parsePlan(text, ["codex"])).toEqual([{ agent: "codex", title: "Code", prompt }]);
});

test("agents outside the team, unknown agents and empty prompts are dropped", () => {
  const tasks = parsePlan(
    plan(
      '[{"agent":"grok","title":"a","prompt":"x"},{"agent":"nobody","title":"b","prompt":"x"},{"agent":"codex","title":"c","prompt":"  "},{"agent":"codex","title":"d","prompt":"ok"}]',
    ),
    ["codex"],
  );
  expect(tasks.map((t) => t.title)).toEqual(["d"]);
});

test("no block, broken JSON or a non-list give no plan", () => {
  expect(parsePlan("Just text, no plan.", ["codex"])).toEqual([]);
  expect(parsePlan(plan("[{ not json"), ["codex"])).toEqual([]);
  expect(parsePlan(plan('{"agent":"codex"}'), ["codex"])).toEqual([]);
});

test("a long plan is cut to the most tasks a team runs at once", () => {
  const many = JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ agent: "codex", title: `t${i}`, prompt: "p" })));
  expect(parsePlan(plan(many), ["codex"])).toHaveLength(6);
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
