import { expect, test } from "bun:test";

// i18n sets <html lang> when it loads; which test file loads it first is up to the machine.
const g = globalThis as Record<string, unknown>;
g.document ??= { documentElement: {} };
const { toPt } = await import("./errors");

test("a fixed message is translated", () => {
  expect(toPt("chat not found")).toBe("Conversa não encontrada");
});

test("placeholders keep their values, over several lines too", () => {
  expect(toPt("could not start `claude` (not found). Is it installed and on PATH?")).toBe(
    "Não foi possível iniciar o `claude` (not found). Ele está instalado e no PATH?",
  );
  expect(toPt("could not create the worktree: fatal: one\nfatal: two")).toBe(
    "Não foi possível criar a worktree: fatal: one\nfatal: two",
  );
  expect(
    toPt(
      "`codex` did not respond: boom\n\nIf you have not signed in yet, run `codex login` in a terminal and send again.",
    ),
  ).toBe(
    "O `codex` não respondeu: boom\n\nSe você ainda não fez login, rode `codex login` em um terminal e envie de novo.",
  );
});

test("our own message wrapped in another is translated too", () => {
  expect(toPt("The chat was not deleted. this chat has no worktree")).toBe(
    "A conversa não foi apagada. Essa conversa não tem worktree",
  );
});

test("only the whole string matches", () => {
  for (const text of [
    "something else",
    "error: chat not found",
    "chat not found\nmore",
    "fatal: not a git repository (or any of the parent directories): .git",
    "facet:untrusted-project:/home/me/repo",
  ])
    expect(toPt(text)).toBe(text);
});
