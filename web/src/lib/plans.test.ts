import { expect, test } from "bun:test";

const store = new Map<string, string>();
let writes = 0;
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    writes++;
    store.set(k, v);
  },
};
const { plans, savePlan } = await import("./plans");

test("a chat stays in plan mode until it is taken out", () => {
  savePlan("a", true, false);
  savePlan("b", true, true);
  expect(plans()).toEqual({ a: false, b: true });
  // The plan arrived, then was rewound.
  savePlan("a", true, true);
  expect(plans().a).toBe(true);
  savePlan("a", true, false);
  expect(plans()).toEqual({ a: false, b: true });
  savePlan("a", false, false);
  expect(plans()).toEqual({ b: true });
  // Nothing new, nothing written: this runs on every send.
  const before = writes;
  savePlan("b", true, true);
  savePlan("never", false, false);
  expect(writes).toBe(before);
});
