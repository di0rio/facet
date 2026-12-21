import { expect, test } from "bun:test";
import { type Bot, botPrompt, isDue, lastSlot, nameFrom, nextSlot, planFull } from "./bots";

const at = (day: number, h: number, min = 0) => new Date(2026, 11, day, h, min).getTime(); // Dec 21 is a Monday
const bot = (o: Partial<Bot>): Bot => ({
  id: "b",
  name: "b",
  shape: "tile",
  agent: "claude",
  model: "",
  instructions: "x",
  project: null,
  every: "daily",
  hour: 9,
  on: true,
  since: 0,
  last: null,
  runs: [],
  ...o,
});

test("the last slot of each schedule", () => {
  expect(lastSlot(bot({ every: "manual" }), at(21, 10))).toBeNull();
  expect(lastSlot(bot({ every: "hourly" }), at(21, 10, 42))).toBe(at(21, 10));
  expect(lastSlot(bot({}), at(21, 10))).toBe(at(21, 9));
  expect(lastSlot(bot({}), at(21, 8))).toBe(at(20, 9));
  expect(lastSlot(bot({ every: "weekdays" }), at(21, 8))).toBe(at(18, 9)); // Friday
  expect(lastSlot(bot({ every: "weekdays" }), at(20, 12))).toBe(at(18, 9));
});

test("the next slot of each schedule", () => {
  expect(nextSlot(bot({ every: "hourly" }), at(21, 10, 42))).toBe(at(21, 11));
  expect(nextSlot(bot({}), at(21, 8))).toBe(at(21, 9));
  expect(nextSlot(bot({}), at(21, 9))).toBe(at(22, 9));
  expect(nextSlot(bot({ every: "weekdays" }), at(18, 10))).toBe(at(21, 9)); // Friday to Monday
  expect(nextSlot(bot({ every: "manual" }), at(21, 8))).toBeNull();
  expect(nextSlot(bot({ on: false }), at(21, 8))).toBeNull();
});

test("a bot runs once per slot, and once for all the missed ones", () => {
  expect(isDue(bot({ since: at(21, 8) }), at(21, 8, 59))).toBe(false); // set at 8: not yesterday's run
  expect(isDue(bot({ since: at(21, 8) }), at(21, 9))).toBe(true);
  expect(isDue(bot({ since: at(21, 9) + 5 }), at(21, 23))).toBe(false);
  expect(isDue(bot({ since: at(15, 9) + 5 }), at(21, 23))).toBe(true);
  expect(isDue(bot({ on: false }), at(21, 10))).toBe(false);
});

test("a bot with no name takes the first words of what it does", () => {
  expect(nameFrom("read the new issues, then pick one")).toBe("Read the new issues");
  expect(nameFrom("  check dependencies and security advisories daily\nmore")).toBe("Check dependencies and security");
  expect(nameFrom("  ")).toBe("");
});

test("the previous answer goes in short", () => {
  expect(botPrompt(" do it ", "")).toBe("do it");
  const p = botPrompt("do it", `${"a".repeat(5000)}END`);
  expect(p).toEndWith("END");
  expect(p.length).toBeLessThan(2100);
});

test("a window almost full holds the bots until it resets", () => {
  const now = at(21, 9);
  expect(planFull(undefined, now)).toBe(false);
  expect(planFull([{ used: 0.5 }, { used: 0.93, resetsAt: now / 1000 + 60 }], now)).toBe(true);
  expect(planFull([{ used: 0.93, resetsAt: now / 1000 - 60 }], now)).toBe(false);
});
