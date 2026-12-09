// The season dates move every year (Carnival and Holy Week follow Easter), so a wrong bound
// would only show up when someone notices the pet without its costume.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { easter, outfitFor } = require("../ui/seasons.js");

const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

test("Easter Sunday", () => {
  assert.equal(day(easter(2026)), "2026-04-05");
  assert.equal(day(easter(2027)), "2027-03-28");
  assert.equal(day(easter(2028)), "2028-04-16");
});

test("each outfit's first and last day in 2027", () => {
  const ranges = {};
  for (let d = new Date(2027, 0, 1); d.getFullYear() === 2027; d.setDate(d.getDate() + 1)) {
    const o = outfitFor(d);
    if (!o) continue;
    (ranges[o] ||= []).push(day(d));
  }
  const span = (o) => [ranges[o][0], ranges[o].at(-1), ranges[o].length];
  assert.deepEqual(span("carnival"), ["2027-02-06", "2027-02-10", 5]); // Saturday to Ash Wednesday
  assert.deepEqual(span("easter"), ["2027-03-22", "2027-03-28", 7]);
  assert.deepEqual(span("junina"), ["2027-06-01", "2027-06-30", 30]);
  assert.deepEqual(span("halloween"), ["2027-10-25", "2027-10-31", 7]);
  assert.deepEqual(span("christmas"), ["2027-12-01", "2027-12-26", 26]);
  assert.deepEqual(span("newyear"), ["2027-01-01", "2027-12-31", 2]);
});
