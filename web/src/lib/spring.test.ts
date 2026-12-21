import { expect, test } from "bun:test";
import { advance, type Spring, settled } from "./spring";

const run = (s: Spring, target: number, secs: number, damping: number, frame = 1 / 60) => {
  let top = s.x;
  for (let t = 0; t < secs; t += frame) {
    advance(s, target, frame, 0.4, damping);
    top = Math.max(top, s.x);
  }
  return top;
};

test("critically damped it arrives without passing the target", () => {
  const s = { x: 0, v: 0 };
  expect(run(s, 1, 1.2, 1)).toBeLessThanOrEqual(1.001);
  expect(settled(s, 1)).toBe(true);
});

test("a new target keeps the speed it had", () => {
  const s = { x: 0, v: 0 };
  run(s, 1, 0.1, 1);
  const v = s.v;
  expect(v).toBeGreaterThan(0);
  advance(s, 0, 0.001, 0.4, 1);
  expect(Math.abs(s.v - v)).toBeLessThan(v * 0.2);
});

test("a late frame does not blow it up", () => {
  const s = { x: 0, v: 0 };
  expect(run(s, 1, 2, 0.8, 0.25)).toBeLessThan(1.2);
});
