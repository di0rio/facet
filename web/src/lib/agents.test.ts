import { expect, test } from "bun:test";
import { blockOf } from "./agents";

const st = (installed: boolean, logged_in: boolean) => ({ installed, logged_in });
const accounts = [
  { id: "main", principal: true },
  { id: "work", principal: false },
];

test("a message is held back when the agent is missing or signed out", () => {
  expect(blockOf(st(false, false), accounts, "main")).toBe("missing");
  expect(blockOf(st(true, false), accounts, "main")).toBe("login");
  expect(blockOf(st(true, true), accounts, "main")).toBeNull();
});

test("a status not read yet never blocks", () => {
  expect(blockOf(undefined, accounts, "main")).toBeNull();
});

test("an extra account never blocks, since its status is not known", () => {
  expect(blockOf(st(true, false), accounts, "work")).toBeNull();
  expect(blockOf(st(false, false), accounts, "work")).toBeNull();
});

test("before the accounts load, only the main one can block", () => {
  expect(blockOf(st(true, false), [], "main")).toBe("login");
  expect(blockOf(st(true, false), [], "work")).toBeNull();
});
