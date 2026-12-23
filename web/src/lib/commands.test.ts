import { expect, test } from "bun:test";
import { type Command, filterCommands } from "./commands";

const cmd = (label: string): Command => ({ id: label, label, icon: null, run: () => {} });
const list = [cmd("New chat"), cmd("Split right"), cmd("Abrir configurações"), cmd("Trocar para Claude")];

test("every word must match, in any order, ignoring case and accents", () => {
  expect(filterCommands(list, "").length).toBe(4);
  expect(filterCommands(list, "right split").map((c) => c.id)).toEqual(["Split right"]);
  expect(filterCommands(list, "CONFIGURACOES").map((c) => c.id)).toEqual(["Abrir configurações"]);
  expect(filterCommands(list, "claude trocar").map((c) => c.id)).toEqual(["Trocar para Claude"]);
  expect(filterCommands(list, "nothing here")).toEqual([]);
  // A chat is also found by its project.
  expect(filterCommands([{ ...cmd("Custom slugs"), meta: "linkvault" }], "vault slug").length).toBe(1);
});
