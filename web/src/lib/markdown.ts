// Agent output is untrusted. Markdown becomes HTML only through DOMPurify, and without forms,
// inputs, ids or classes: nothing that could submit, navigate, or pass for app UI.
//
// A reply is rendered per top-level block (paragraph, list, code block...). While it streams only
// the last block keeps changing, so the earlier ones come from the cache and React leaves their
// DOM alone: a text selection in an earlier paragraph survives the stream, and a long reply no
// longer costs a full parse on every frame.
import DOMPurify from "dompurify";
import type { Links, Token, Tokens } from "marked";
import { lexBlocks, md } from "./blocks";
import { t } from "./i18n";

const PURIFY = {
  FORBID_TAGS: ["form", "input", "button", "textarea", "select", "style", "img"],
  FORBID_ATTR: ["style", "id"],
};
// The one class that survives is `language-xxx` on <code>: it only names the highlighter.
DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
  if (data.attrName === "class" && !(node.nodeName === "CODE" && /^language-[\w+#.-]+$/.test(data.attrValue))) {
    data.keepAttr = false;
  }
});

let hljs: typeof import("./highlight").default | null = null;
let loading: Promise<void> | null = null;
/** Brings the highlighter in. Whoever is about to show code waits for it, so code never repaints;
 * if it fails to load, code shows without colours. */
export function loadHighlight(): Promise<void> {
  loading ??= import("./highlight").then(
    (m) => {
      hljs = m.default;
      // Anything drawn before it came is drawn again, with colours, the next time it is asked for.
      cache.clear();
      itemCache.clear();
    },
    () => {
      loading = null;
    },
  );
  return loading;
}

function highlight(code: Element) {
  const lang = /(?:^|\s)language-([\w+#.-]+)/.exec(code.className)?.[1]?.toLowerCase();
  if (!lang || !hljs?.getLanguage(lang)) return;
  try {
    // hljs escapes the source; the result only adds <span class="hljs-*">.
    code.innerHTML = hljs.highlight(code.textContent ?? "", { language: lang, ignoreIllegals: true }).value;
    code.classList.add("hljs");
  } catch {
    /* stays plain */
  }
}

const codeButton = (cls: string, label: string, inner: string) => {
  const btn = document.createElement("button");
  btn.className = `code-btn ${cls}`;
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.dataset.tip = label;
  btn.innerHTML = inner;
  return btn;
};

// Each code block gets a header, as in Claude and Grok: the language, then line wrap and copy
// (handled by delegation in the thread). Colours only once it cannot be unfinished.
function decorate(html: string, open: boolean) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  for (const pre of tpl.content.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    if (code && !open) highlight(code);
    const box = document.createElement("div");
    box.className = "code";
    const head = document.createElement("div");
    head.className = "code-head";
    const lang = document.createElement("span");
    const id = /(?:^|\s)language-([\w+#.-]+)/.exec(code?.className ?? "")?.[1] ?? "";
    lang.textContent = hljs?.getLanguage(id)?.name ?? id;
    const wrap = codeButton("code-wrap", t.app.wrapCode, '<svg><use href="#i-wrap"/></svg>');
    wrap.setAttribute("aria-pressed", "false");
    head.append(
      lang,
      wrap,
      codeButton(
        "code-copy",
        t.app.copyCode,
        '<svg><use href="#i-copy"/></svg><svg class="tick" viewBox="0 0 24 24"><path pathLength="1" d="m4 12 5 5L20 6"/></svg>',
      ),
    );
    pre.replaceWith(box);
    box.append(head, pre);
  }
  // A wide table scrolls inside this box; the table itself keeps display: table, so screen
  // readers still navigate it by cell.
  for (const table of tpl.content.querySelectorAll("table")) {
    const box = document.createElement("div");
    box.className = "table-wrap";
    table.replaceWith(box);
    box.append(table);
  }
  return tpl.innerHTML;
}

const toHtml = (token: Token, links: Links, open: boolean) =>
  decorate(
    DOMPurify.sanitize(md.parser(Object.assign([token], { links })), PURIFY) as unknown as string,
    open && token.type === "code",
  );

// `refs`: the link definitions, in the key because a reference resolves only once its definition
// arrives. Worked out once per render, not once per block.
const cache = new Map<string, string>();
function renderBlock(token: Token, links: Links, refs: string, open: boolean) {
  const key = `${open ? 1 : 0}\0${refs}\0${token.raw}`;
  let html = cache.get(key);
  if (html === undefined) {
    html = toHtml(token, links, open);
    if (cache.size > 2000) cache.clear();
    cache.set(key, html);
  }
  return html;
}

/** A list kept item by item. A long list is one block: rendering it as one string replaced every
 * item on each streamed frame, and WebKitGTK laid out all of them again (19fps with 3 panes). */
export type ListBlock = { ordered: boolean; start: number | null; items: string[] };
export type Block = string | ListBlock;

const itemCache = new Map<string, string>();
function renderList(token: Tokens.List, links: Links, refs: string, open: boolean): ListBlock {
  const items = token.items.map((item, i) => {
    const last = open && i === token.items.length - 1;
    // `loose` is in the key: a blank line later in the stream turns every item into paragraphs.
    const key = `${last ? 1 : 0}\0${refs}\0${item.loose ? 1 : 0}\0${token.ordered ? 1 : 0}\0${item.raw}`;
    let html = itemCache.get(key);
    if (html === undefined) {
      const one = { ...token, items: [item], raw: item.raw };
      const tpl = document.createElement("template");
      // Not through renderBlock: its key is the raw, and an item keeps its raw when the list turns loose.
      tpl.innerHTML = toHtml(one, links, last);
      html = tpl.content.querySelector("li")?.innerHTML ?? "";
      if (itemCache.size > 4000) itemCache.clear();
      itemCache.set(key, html);
    }
    return html;
  });
  const start = typeof token.start === "number" ? token.start : 1;
  return { ordered: token.ordered, start: token.ordered && start !== 1 ? start : null, items };
}

/** The reply as blocks. `streaming`: the last block may still be cut in the middle. */
export function renderBlocks(text: string, streaming = false): Block[] {
  const lexed = lexBlocks(text);
  const blocks = lexed.blocks.filter((tk) => tk.type !== "space");
  const refs = Object.keys(lexed.links).length ? JSON.stringify(lexed.links) : "";
  return blocks.map((tk, i) => {
    const open = streaming && i === blocks.length - 1;
    return tk.type === "list"
      ? renderList(tk as Tokens.List, lexed.links, refs, open)
      : renderBlock(tk, lexed.links, refs, open);
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** One line of a file, coloured by its extension. Safe as HTML: hljs escapes, and so do we without it. */
export function highlightLine(text: string, path: string) {
  const lang = /\.([\w+]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
  return hljs?.getLanguage(lang)
    ? hljs.highlight(text, { language: lang, ignoreIllegals: true }).value
    : escapeHtml(text);
}
export function highlightDiff(text: string) {
  return hljs ? hljs.highlight(text, { language: "diff", ignoreIllegals: true }).value : escapeHtml(text);
}
