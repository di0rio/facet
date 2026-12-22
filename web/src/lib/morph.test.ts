import { expect, test } from "bun:test";
import { filling, outline } from "./morph";

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });

test("the pieces land on the edges of the boxes, shared by their size", () => {
  const small = box(0, 0, 60, 60);
  const big = box(120, 0, 180, 180);
  const pts = outline([small, big], 160);
  expect(pts).toHaveLength(160);
  const on = (b: typeof small, [x, y]: [number, number]) =>
    x >= b.left &&
    x <= b.left + b.width &&
    y >= b.top &&
    y <= b.top + b.height &&
    (x === b.left || x === b.left + b.width || y === b.top || y === b.top + b.height);
  expect(pts.every((p) => on(small, p) || on(big, p))).toBe(true);
  // Three times the edge, three times the pieces.
  expect(pts.filter((p) => on(small, p))).toHaveLength(40);
});

test("nothing on screen gives nothing to fly", () => {
  expect(outline([], 50)).toEqual([]);
});

test("what breaks up starts from inside its box", () => {
  const pts = filling([box(10, 20, 200, 100)], 200);
  expect(pts.length).toBeGreaterThan(150);
  expect(pts.every(([x, y]) => x > 10 && x < 210 && y > 20 && y < 120)).toBe(true);
});
