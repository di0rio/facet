import { expect, test } from "bun:test";
import type { Conv } from "../state/ui";
import { splitConvs } from "./convs";

const conv = (id: string, flags: Partial<Conv> = {}): Conv => ({
  id,
  title: id,
  agent: "claude",
  updatedAt: 0,
  ...flags,
});
const ids = (list: Conv[]) => list.map((c) => c.id);

test("pinned go on top, archived leave the list", () => {
  const list = [
    conv("a"),
    conv("p", { pinned: true }),
    conv("x", { archived: true }),
    conv("px", { pinned: true, archived: true }),
  ];
  const s = splitConvs(list, "");
  expect(ids(s.pinned)).toEqual(["p"]);
  expect(ids(s.rest)).toEqual(["a"]);
  expect(ids(s.archived)).toEqual(["x", "px"]);
});

test("a search finds archived chats in their usual place", () => {
  const list = [conv("a"), conv("x", { archived: true }), conv("p", { pinned: true })];
  const s = splitConvs(list, "bolo");
  expect(s.archived).toEqual([]);
  expect(ids(s.rest)).toEqual(["a", "x"]);
  expect(ids(s.pinned)).toEqual(["p"]);
});
