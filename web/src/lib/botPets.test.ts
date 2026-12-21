import { expect, test } from "bun:test";
import { BOT_PETS, BOT_SPRITES } from "./botPets";

test("every bot pet fits the canvas and uses its own colours", () => {
  for (const id of BOT_PETS) {
    const s = BOT_SPRITES[id];
    expect(s.body.length).toBe(15);
    for (const row of [...s.body, ...s.legs]) {
      expect(row.length).toBe(16);
      for (const ch of row.replaceAll(".", "")) expect(Object.keys(s.pal)).toContain(ch);
    }
    expect(Object.keys(s.pal)).toEqual(expect.arrayContaining([s.eye, s.shut, s.arms.c]));
  }
});
