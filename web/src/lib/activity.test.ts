import { expect, test } from "bun:test";
import type { Step } from "./activity";

// i18n sets <html lang> when it loads; the summary only needs its strings.
const g = globalThis as Record<string, unknown>;
g.document ??= { documentElement: {} };
const { summary } = await import("./activity");

let key = 0;
const tool = (tool: string, status = "done"): Step => ({ k: "tool", key: key++, id: "", title: "", tool, status });
const think = (secs: number): Step => ({ k: "think", key: key++, text: "", from: 0, done: true, secs });

test("activity line counts each kind and the failures", () => {
  expect(summary([tool("execute"), tool("execute", "failed"), tool("write"), think(2)], false)).toEqual([
    "Ran",
    "2 commands, edited 1 file (1 failed)",
  ]);
  expect(summary([tool("read"), tool("read"), tool("search")], true)).toEqual(["Exploring", "2 files, 1 search"]);
  expect(summary([tool("read"), tool("search"), tool("search")], false)).toEqual(["Explored", "1 file, 2 searches"]);
  expect(summary([think(3), think(4)], false)).toEqual(["Thought", "7s"]);
});
