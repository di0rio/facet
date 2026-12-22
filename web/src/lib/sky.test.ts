import { expect, test } from "bun:test";
import { dissolve, paintSky, type Rgb } from "./sky";

const A: Rgb = [255, 0, 0];
const B: Rgb = [0, 0, 255];

test("the sky never reaches the canvas's bottom edge", () => {
  const w = 120;
  const h = 60;
  for (const seed of [0, 1, 2, 3, 4, 5]) {
    for (const strip of [false, true]) {
      const px = paintSky(w, h, seed, [A, B], strip);
      expect(px.some((v) => v > 0)).toBe(true);
      expect(px.subarray((h - 1) * w * 4).every((v) => v === 0)).toBe(true);
    }
  }
});

test("a dissolve starts at one sky and ends at the other", () => {
  const from = paintSky(40, 20, 1, [A, B]);
  const to = paintSky(40, 20, 2, [B, A]);
  expect(dissolve(from, to, 40, 0)).toEqual(from);
  expect(dissolve(from, to, 40, 1)).toEqual(to);
});
