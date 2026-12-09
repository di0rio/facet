// The season dates move every year (Carnival and Holy Week follow Easter), so a wrong bound
// would only show up when someone notices the pet without its costume. Run with `bun test web`.
import { expect, test } from "bun:test";
import { easter, outfitFor } from "./seasons";

const day = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

test("Easter Sunday", () => {
  expect(day(easter(2026))).toBe("2026-04-05");
  expect(day(easter(2027))).toBe("2027-03-28");
  expect(day(easter(2028))).toBe("2028-04-16");
});

test("each outfit's first and last day in 2027", () => {
  const ranges: Record<string, string[]> = {};
  for (let d = new Date(2027, 0, 1); d.getFullYear() === 2027; d.setDate(d.getDate() + 1)) {
    const o = outfitFor(d);
    if (!o) continue;
    ranges[o] ??= [];
    ranges[o].push(day(d));
  }
  const span = (o: string) => [ranges[o][0], ranges[o].at(-1), ranges[o].length];
  expect(span("carnival")).toEqual(["2027-02-06", "2027-02-10", 5]); // Saturday to Ash Wednesday
  expect(span("easter")).toEqual(["2027-03-22", "2027-03-28", 7]);
  expect(span("junina")).toEqual(["2027-06-01", "2027-06-30", 30]);
  expect(span("halloween")).toEqual(["2027-10-25", "2027-10-31", 7]);
  expect(span("christmas")).toEqual(["2027-12-01", "2027-12-26", 26]);
  expect(span("newyear")).toEqual(["2027-01-01", "2027-12-31", 2]);
});
