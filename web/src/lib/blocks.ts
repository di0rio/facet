// Splits markdown into top-level blocks, incrementally while a reply streams. Re-lexing the whole
// reply on every frame made a long answer cost O(n) per frame, O(n²) overall (53ms a frame at 250
// paragraphs in WebKitGTK). A streamed reply only grows at its end, so the blocks well before it
// are final: those are kept and only the text after them is lexed again.
//
// A list is one block, so a long list still cost a full lex per frame (~48ms at 400 items). There
// every item before the last one is final too, and only the last item is lexed again. The cut
// reuses marked's own items instead of a second markdown grammar, so nothing can drift from it.
// No DOM here, so it runs under `bun test`.
import { type Links, Marked, type Token, type Tokens } from "marked";

// Its own instance with the options baked in: `marked.lexer(md, { breaks: true })` drops the option
// for inline text, so a reply's single newlines came out as spaces.
export const md = new Marked({ breaks: true });

/** The list that ends the kept text: its items before the last one, already final. */
type OpenList = { token: Tokens.List; items: Tokens.ListItem[] };
// `seen` is the whole text this was cut from. The kept blocks are final only for texts that grow
// from it: "- a\n\nx" closes the list, but "- a\n\n- b" (same prefix) makes it loose.
type Lexed = { seen: string; prefix: string; blocks: Token[]; links: Links; list?: OpenList };
// A few at once: split panes stream side by side, each with its own reply.
const recent: Lexed[] = [];
const KEEP = 8;

function lexAll(text: string) {
  const all = md.lexer(text);
  return { blocks: [...all] as Token[], links: all.links };
}

// Lexes the last kept item again with the new text after it. That item is thrown away: it only
// gives the lexer the list's marker and looseness, so the new items come out as a full lex would.
function continueList(list: OpenList, rest: string): { blocks: Token[]; links: Links } | null {
  const last = list.items[list.items.length - 1];
  // Looseness can come from any earlier item; a blank line after the seed makes this lex loose too.
  const seed = list.token.loose ? last.raw.replace(/\n*$/, "\n\n") : last.raw;
  const tail = md.lexer(seed + rest);
  const head = tail[0];
  // No shortcut when the list ended, the seed took in the new text (a marker typed as "-" turned
  // into an indented line), or the list changed looseness (that rewrites every item).
  if (head?.type !== "list" || head.items[0]?.raw !== seed) return null;
  if (head.loose !== list.token.loose) return null;
  const items = [...list.items, ...head.items.slice(1)];
  const raw = items.map((it) => it.raw).join("");
  return { blocks: [{ ...head, start: list.token.start, items, raw }, ...tail.slice(1)], links: tail.links };
}

/** Top-level tokens of `text` (space tokens included, so their raws add up to the text). */
export function lexBlocks(text: string): { blocks: Token[]; links: Links } {
  let hit: Lexed | undefined;
  for (const e of recent) if (text.startsWith(e.seen) && (!hit || e.prefix.length > hit.prefix.length)) hit = e;
  let blocks: Token[] | null = null;
  let links: Links = {};
  if (hit?.prefix) {
    const rest = text.slice(hit.prefix.length);
    const tail = hit.list ? continueList(hit.list, rest) : lexAll(rest);
    // A new link definition ([ref]: url) changes links in the kept blocks too: lex it all again.
    const newRef = tail && Object.keys(tail.links).some((k) => !(k in hit.links));
    if (tail && !newRef) {
      blocks = [...hit.blocks, ...tail.blocks];
      // The first definition of a label wins, as in a full lex.
      links = { ...tail.links, ...hit.links };
    }
  }
  if (!blocks) ({ blocks, links } = lexAll(text));
  // A block is not final just because another one follows: in "1. a\n\n2" the "2" still becomes an
  // item of the list, and without a blank line a paragraph or a definition takes in the next lines.
  // So only blocks before the last two real ones, ending at a blank line, are kept.
  const real = blocks.flatMap((b, i) => (b.type === "space" ? [] : [i]));
  let cut = real.length > 2 ? real[real.length - 2] : 0;
  while (cut > 0 && blocks[cut - 1].type !== "space") cut--;
  // A list right after the kept blocks is the exception: its items before the last one are final.
  let at = cut;
  while (blocks[at]?.type === "space") at++;
  let list: OpenList | undefined;
  const open = blocks[at];
  if (open?.type === "list" && open.items.length > 1) {
    cut = at;
    list = { token: open as Tokens.List, items: (open as Tokens.List).items.slice(0, -1) };
  }
  const kept = blocks.slice(0, cut);
  let prefix = kept.map((b) => b.raw).join("");
  if (list) prefix += list.items.map((it) => it.raw).join("");
  // The lexer normalizes some input (\r\n): then the raws do not spell the text, and it is not kept.
  // `links` must hold only the kept blocks' definitions: one still being typed ("[r]: h") would
  // otherwise outlive its final form. A tail that may hold one is not kept (no "]:", no definition).
  const tailDefs = text.slice(prefix.length).includes("]:");
  if (prefix && text.startsWith(prefix) && prefix !== hit?.prefix && !tailDefs) {
    recent.unshift({ seen: text, prefix, blocks: kept, links, list });
    recent.length = Math.min(recent.length, KEEP);
  }
  return { blocks, links };
}
