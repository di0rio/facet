import { expect, test } from "bun:test";
import { diffLines, lineComment } from "./diff";

const DIFF = `diff --git a/x.ts b/x.ts
--- a/x.ts
+++ b/x.ts
@@ -10,3 +10,4 @@ fn
 keep
-old
+new
+more
 tail
`;

test("lines get their number in the new file", () => {
  const l = diffLines(DIFF);
  expect(l.map((x) => [x.kind, x.line])).toEqual([
    ["meta", null],
    ["meta", null],
    ["meta", null],
    ["meta", null],
    ["ctx", 10],
    ["del", 11],
    ["add", 11],
    ["add", 12],
    ["ctx", 13],
  ]);
});

test("a comment quotes the line and names the place", () => {
  const add = diffLines(DIFF)[6];
  expect(lineComment("x.ts", add, " rename it ")).toBe("On line `x.ts:11`:\n> new\n\nrename it");
  const del = diffLines(DIFF)[5];
  expect(lineComment("x.ts", del, "why?")).toBe("On removed line `x.ts:11`:\n> old\n\nwhy?");
});
