import { expect, test } from "bun:test";
import { type Check, checkComment, countChecks, prDefaults } from "./checks";

const check = (state: Check["state"]): Check => ({ name: "x", state, url: "", job: null });

test("checks are counted by state", () => {
  expect(countChecks([check("passed"), check("failed"), check("passed")])).toEqual({
    passed: 2,
    failed: 1,
    running: 0,
  });
});

test("a log with a code fence stays inside its own", () => {
  expect(checkComment("test", "```\nboom\n```")).toEndWith("````\n```\nboom\n```\n````");
});

test("a pull request starts from its commits", () => {
  expect(prDefaults(["feat: a"])).toEqual({ title: "feat: a", body: "" });
  expect(prDefaults(["feat: a", "fix: b"])).toEqual({ title: "feat: a", body: "- feat: a\n- fix: b" });
  expect(prDefaults([])).toEqual({ title: "", body: "" });
});
