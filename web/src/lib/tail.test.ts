import { expect, test } from "bun:test";
import { firstShown, TAIL } from "./tail";

const keys = (n: number) => Array.from({ length: n }, (_, i) => i + 10);

test("a short chat is drawn whole", () => {
  expect(firstShown([], -1)).toBe(0);
  expect(firstShown(keys(TAIL), -1)).toBe(0);
});

test("a long chat starts at its last rows", () => {
  expect(firstShown(keys(200), -1)).toBe(10 + 200 - TAIL);
});

test("a running turn is always whole", () => {
  expect(firstShown(keys(200), 150)).toBe(160);
  expect(firstShown(keys(200), 199)).toBe(10 + 200 - TAIL);
  expect(firstShown(keys(200), 0)).toBe(0);
});
