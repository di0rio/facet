import { expect, test } from "bun:test";
import { newSpectrum, paintSpectrum } from "./ultra";

const lit = (px: Uint8ClampedArray) => px.filter((v, i) => i % 4 === 3 && v > 0).length;

test("the spectrum jumps, calms down and dies out", () => {
  const [w, h] = [96, 30];
  const s = newSpectrum(w);
  const run = (from: number, calm: number, kick: number) => {
    let px = new Uint8ClampedArray();
    for (let f = 0; f < 90; f++) px = paintSpectrum(s, w, h, from + f / 60, calm, kick);
    return lit(px);
  };
  const kick = run(0, 9, 1);
  const calm = run(2, 9, 0);
  expect(kick).toBeGreaterThan(calm * 2);
  expect(calm).toBeGreaterThan(0);
  expect(run(4, 0, 0)).toBe(0);
});
