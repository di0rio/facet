import { expect, test } from "bun:test";
import { BOT_PETS, BOT_SPRITES } from "./botPets";
import { blocks, heights } from "./portrait";

test("the middle of a shape stands out more than its outline", () => {
  const h = heights([".....", ".aaa.", ".aaa.", ".aaa.", "....."]);
  expect(h[2][2]).toBeGreaterThan(h[1][1]);
  expect(h[0][0]).toBe(0);
});

test("every pet has a face in front and none on its back", () => {
  for (const id of BOT_PETS) {
    const s = BOT_SPRITES[id];
    const list = blocks(s, false);
    const eyes = list.filter((b) => s.eyes.some(([x, y]) => b.x === x && b.y === y));
    expect(eyes.length).toBe(2);
    for (const e of eyes) {
      expect(e.front).toBe(s.pal[s.eye]);
      expect(e.back).toBe(s.pal.h);
    }
    // Blinking closes the upper half.
    expect(blocks(s, true).filter((b) => b.front === s.pal[s.eye]).length).toBeLessThan(
      list.filter((b) => b.front === s.pal[s.eye]).length,
    );
  }
});
