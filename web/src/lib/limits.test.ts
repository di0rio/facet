import { expect, test } from "bun:test";
import { levelOf, limitAlerts } from "./limits";

test("levels", () => {
  expect([0.5, 0.8, 0.94, 0.95, 1].map(levelOf)).toEqual([0, 80, 80, 95, 95]);
});

test("each level is announced once per window cycle", () => {
  const w = (used: number, resetsAt = 2000) => [{ name: "5h", used, resetsAt }];
  let r = limitAlerts("claude:main", w(0.82), {}, 1000);
  expect(r.alerts.map((a) => a.level)).toEqual([80]);
  r = limitAlerts("claude:main", w(0.85), r.warned, 1000);
  expect(r.alerts).toEqual([]);
  r = limitAlerts("claude:main", w(0.96), r.warned, 1000);
  expect(r.alerts.map((a) => a.level)).toEqual([95]);
  // A new cycle (another reset time) starts over, and the old record is dropped once it passed.
  r = limitAlerts("claude:main", w(0.81, 3000), r.warned, 2500);
  expect(r.alerts.map((a) => a.level)).toEqual([80]);
  expect(Object.keys(r.warned)).toEqual(["claude:main:5h@3000"]);
});
