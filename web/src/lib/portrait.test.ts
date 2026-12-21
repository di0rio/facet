import { expect, test } from "bun:test";
import { BOT_SHAPES, facets, outline, SHAPES, type XY } from "./portrait";

const area = (p: XY[]) =>
  Math.abs(p.reduce((n, [x, y], i) => n + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0)) / 2;

/** For convex shapes: the point is on the same side of every edge. */
const inside = (p: XY[], [x, y]: XY) => {
  const sides = p.map(([ax, ay], i) => {
    const [bx, by] = p[(i + 1) % p.length];
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  });
  return sides.every((v) => v >= -1e-9) || sides.every((v) => v <= 1e-9);
};

test("the facets cover their shape, but for the gaps", () => {
  for (const id of BOT_SHAPES) {
    const whole = area(outline(SHAPES[id]));
    const cut = facets(id).reduce((n, f) => n + area(f.points), 0);
    expect(cut / whole).toBeGreaterThan(0.86);
    expect(cut / whole).toBeLessThan(0.97);
  }
});

test("each shape can be cut and coloured, and holds its eyes", () => {
  for (const id of BOT_SHAPES) {
    const s = SHAPES[id];
    expect(s.colors.length).toBe(s.cuts.length);
    s.cuts.forEach((from, i) => {
      const next = i + 1 < s.cuts.length ? s.cuts[i + 1] : s.cuts[0] + 360;
      expect(next - from).toBeGreaterThan(0);
      expect(next - from).toBeLessThan(180);
    });
    // Both eyes are inside the facet that is the face.
    const face = facets(id)[s.face].points;
    for (const side of [-0.3, 0.3])
      for (const dy of [-0.2, 0.2]) expect(inside(face, [s.eyesAt[0] + side, s.eyesAt[1] + dy])).toBe(true);
    for (const f of facets(id)) expect(area(f.points)).toBeGreaterThan(0.12);
  }
});
