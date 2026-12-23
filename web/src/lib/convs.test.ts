import { expect, test } from "bun:test";
import type { Conv } from "../state/ui";
import { byFolder, initials, moveProject, orderProjects, resumable, splitConvs } from "./convs";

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

test("projects keep the order they were dragged into; new ones come first", () => {
  expect(orderProjects(["c", "a", "b"], [])).toEqual(["c", "a", "b"]);
  expect(orderProjects(["c", "a", "b"], ["b", "a", "c"])).toEqual(["b", "a", "c"]);
  expect(orderProjects(["n", "a", "b"], ["b", "a"])).toEqual(["n", "b", "a"]);
  // A saved folder with no chats left just drops out.
  expect(orderProjects(["a"], ["gone", "a"])).toEqual(["a"]);
});

test("moving a project lands it before or after the target", () => {
  expect(moveProject(["a", "b", "c"], "a", "c", true)).toEqual(["b", "c", "a"]);
  expect(moveProject(["a", "b", "c"], "c", "a", false)).toEqual(["c", "a", "b"]);
  expect(moveProject(["a", "b", "c"], "b", "b", true)).toEqual(["a", "b", "c"]);
  expect(moveProject(["a", "b"], "a", "missing", true)).toEqual(["a", "b"]);
});

test("a project's chats go by folder, the project's own first", () => {
  const list = [conv("w", { worktree: "/p-wt" }), conv("a"), conv("w2", { worktree: "/p-wt" }), conv("b")];
  expect(byFolder(list, "/p").map((g) => [g.dir, ids(g.list)])).toEqual([
    ["/p", ["a", "b"]],
    ["/p-wt", ["w", "w2"]],
  ]);
  expect(byFolder([conv("w", { worktree: "/x" })], "/p").map((g) => g.dir)).toEqual(["/x"]);
});

test("a project with no icon goes by its initials", () => {
  expect(["facet", "oss-board", "q", "", "ação"].map(initials)).toEqual(["Fa", "OB", "Q", "", "Aç"]);
});

test("the home lists what waits for the user first, then the latest", () => {
  const list = [
    conv("old", { updatedAt: 1 }),
    conv("new", { updatedAt: 9 }),
    conv("run", { updatedAt: 2 }),
    conv("ask", { updatedAt: 3, project: "/p" }),
    conv("ready", { updatedAt: 4 }),
    conv("gone", { updatedAt: 99, archived: true }),
  ];
  const states = new Map([
    ["run", "running"],
    ["ask", "needs"],
    ["ready", "unread"],
  ]);
  expect(ids(resumable(list, states, null, 4))).toEqual(["ask", "ready", "run", "new"]);
  expect(ids(resumable(list, states, "/p", 4))).toEqual(["ask"]);
});
