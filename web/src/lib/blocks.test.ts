// The incremental split must match a full lex at every point of a stream, or a block would render
// differently mid-reply than after it.
import { expect, test } from "bun:test";
import { lexBlocks, md } from "./blocks";

const SAMPLE = [
  "# Title\n\nSome *text* with a [link][ref].\nSecond line.\n\n",
  "- one\n- two\n  continued\n- three\n\n",
  "1. a\n2. b\n\nPara after list\n===\n\n",
  "```ts\nconst x = 1;\n\nconst y = 2;\n```\n\n",
  "| a | b |\n|---|---|\n| 1 | 2 |\n\n",
  "> quote\n> more\n\n    indented code\n\nText\n- list right after\n\n",
  "[ref]: https://example.com\n\nEnd.",
].join("");

const html = (text: string) => {
  const { blocks, links } = lexBlocks(text);
  return blocks
    .filter((b) => b.type !== "space")
    .map((b) => md.parser(Object.assign([b], { links })))
    .join("");
};
const full = (text: string) => {
  const all = md.lexer(text);
  return all
    .filter((b) => b.type !== "space")
    .map((b) => md.parser(Object.assign([b], { links: all.links })))
    .join("");
};

test("every streamed prefix splits like a full lex", () => {
  for (let i = 1; i <= SAMPLE.length; i++) {
    const text = SAMPLE.slice(0, i);
    expect(html(text)).toBe(full(text));
  }
});

test("two replies streaming at once keep their own blocks", () => {
  const a = "Alpha one.\n\nAlpha two.\n\n";
  const b = "- beta\n- list\n\n";
  for (let i = 1; i <= 40; i++) {
    const ta = (a + a).slice(0, i);
    const tb = (b + b + b).slice(0, i);
    expect(html(ta)).toBe(full(ta));
    expect(html(tb)).toBe(full(tb));
  }
});

// Lists are lexed item by item while they stream; these are the shapes that change how marked
// groups items (looseness, markers, numbering, tasks, nesting, what ends a list).
const LISTS = [
  "- a\n- b\n- c\n",
  "- a\n- b\n\nparágrafo\n",
  "- foo\nbar\n- baz\n",
  "- a\n  continua\n- b\n",
  "- a\n  - n1\n  - n2\n- b\n",
  "- a\n\n- b\n\n- c\n",
  "- a\n- b\n\n- c\n- d\n",
  "- a\n\n  more\n- b\n- c\n",
  "1. a\n2. b\n3. c\n",
  "1. a\n1. b\n1. c\n",
  "7. a\n8. b\n9. c\n",
  "1. a\n2) b\n3) c\n",
  "- a\n* b\n* c\n",
  "+ a\n+ b\n- c\n",
  "- [ ] a\n- [x] b\n- [ ] c\n",
  "- [ ] a\n\n- [x] b\n- [ ] c\n",
  "- a\n- b\n```\ncode\n```\n",
  "- a\n- b\n# head\n",
  "- a\n- b\n---\n",
  "- a\n- b\n> c\n",
  "   - a\n   - b\n   - c\n",
  "intro\n\n- a\n- b\n- [x][r]\n\n[r]: https://example.com\n",
  // A block can still change after the next one starts: "2" becomes an item of the list above,
  // a paragraph takes in an ordered list that does not start at 1, a definition an indented line.
  "1. um\n\n2. dois\n\n3. três\n\nfim\n",
  "- a\n- b\n\nfim\n\n- c\n",
  "x\n3. t\n- a\n",
  "[x]: https://e.com\n    y\n",
];

test("every streamed prefix of a list splits like a full lex", () => {
  for (const src of LISTS) {
    for (let i = 1; i <= src.length; i++) {
      const text = src.slice(0, i);
      expect(html(text)).toBe(full(text));
    }
  }
});

test("a long list lexes only its last item per frame", () => {
  const item = "- item com `código` e um [link](https://example.com/x) e **negrito**\n";
  const text = item.repeat(400);
  for (let n = 1; n <= 400; n++) lexBlocks(item.repeat(n));
  let lexed = 0;
  const lexer = md.lexer.bind(md);
  md.lexer = (src: string) => {
    lexed += src.length;
    return lexer(src);
  };
  try {
    lexBlocks(`${text}- open`);
  } finally {
    md.lexer = lexer;
  }
  // Counts characters, not time: a timing check would flake on a busy CI runner.
  expect(lexed).toBeLessThan(item.length * 3);
});
