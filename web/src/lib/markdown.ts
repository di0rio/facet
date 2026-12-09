// Agent output is untrusted. Markdown becomes HTML only through DOMPurify, and without forms,
// inputs, ids or classes: nothing that could submit, navigate, or pass for app UI.
//
// A reply is rendered per top-level block (paragraph, list, code block...). While it streams only
// the last block keeps changing, so the earlier ones come from the cache and React leaves their
// DOM alone: a text selection in an earlier paragraph survives the stream, and a long reply no
// longer costs a full parse on every frame.
import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/common";
import type { Links, Token } from "marked";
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

function highlight(code: Element) {
  const lang = /(?:^|\s)language-([\w+#.-]+)/.exec(code.className)?.[1]?.toLowerCase();
  if (!lang || !hljs.getLanguage(lang)) return;
  try {
    // hljs escapes the source; the result only adds <span class="hljs-*">.
    code.innerHTML = hljs.highlight(code.textContent ?? "", { language: lang, ignoreIllegals: true }).value;
    code.classList.add("hljs");
  } catch {
    /* stays plain */
  }
}

// Each code block gets its copy button (handled by delegation in the thread) and, unless it may
// still be unfinished, its colors.
function decorate(html: string, open: boolean) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  for (const pre of tpl.content.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    if (code && !open) highlight(code);
    const box = document.createElement("div");
    box.className = "code";
    const btn = document.createElement("button");
    btn.className = "code-copy";
    btn.type = "button";
    btn.setAttribute("aria-label", t.app.copyCode);
    btn.innerHTML = '<svg><use href="#i-copy"/></svg>';
    pre.replaceWith(box);
    box.append(pre, btn);
  }
  return tpl.innerHTML;
}

// `refs`: the link definitions, in the key because a reference resolves only once its definition
// arrives. Worked out once per render, not once per block.
const cache = new Map<string, string>();
function renderBlock(token: Token, links: Links, refs: string, open: boolean) {
  const key = `${open ? 1 : 0}\0${refs}\0${token.raw}`;
  let html = cache.get(key);
  if (html === undefined) {
    const list = Object.assign([token], { links });
    html = decorate(DOMPurify.sanitize(md.parser(list), PURIFY) as unknown as string, open && token.type === "code");
    if (cache.size > 2000) cache.clear();
    cache.set(key, html);
  }
  return html;
}

/** The reply as HTML blocks. `streaming`: the last block may still be cut in the middle. */
export function renderBlocks(text: string, streaming = false): string[] {
  const lexed = lexBlocks(text);
  const blocks = lexed.blocks.filter((tk) => tk.type !== "space");
  const refs = Object.keys(lexed.links).length ? JSON.stringify(lexed.links) : "";
  return blocks.map((tk, i) => renderBlock(tk, lexed.links, refs, streaming && i === blocks.length - 1));
}

export function highlightDiff(text: string) {
  return hljs.highlight(text, { language: "diff", ignoreIllegals: true }).value;
}
