import { expect, test } from "bun:test";

// i18n sets <html lang> when it loads; which test file loads it first is up to the machine.
const g = globalThis as Record<string, unknown>;
g.document ??= { documentElement: {} };
const { elapsed, tipText } = await import("./usage");

test("how much of a window has gone by", () => {
  const now = 1_000_000;
  expect(elapsed({ name: "5h", used: 0.1, resetsAt: now + 2.5 * 3600 }, now)).toBe(0.5);
  expect(elapsed({ name: "5h", used: 0.1 }, now)).toBeUndefined();
  expect(elapsed({ name: "5h", used: 0.1, resetsAt: now - 1 }, now)).toBeUndefined();
  expect(elapsed({ name: "30d", used: 0.1, resetsAt: now + 60 }, now)).toBeUndefined();
});

test("a tip keeps its numbers in the other language, and an unknown one stays", () => {
  const pt = (en: string) => (en === "up to # tokens, # times" ? "até # tokens, # vezes" : en);
  expect(tipText("up to 19k tokens, 17 times", pt)).toBe("até 19k tokens, 17 vezes");
  expect(tipText("used 3 of 4 #tags", pt)).toBe("used 3 of 4 #tags");
});
