// A unified diff split into lines, each with its number in the new file, so a comment can say
// exactly where it points.

export type DiffLine = { text: string; kind: "add" | "del" | "ctx" | "meta"; line: number | null };

export function diffLines(text: string): DiffLine[] {
  const out: DiffLine[] = [];
  let next: number | null = null;
  for (const raw of text.replace(/\n$/, "").split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      next = Number(hunk[1]);
      out.push({ text: raw, kind: "meta", line: null });
    } else if (next === null || raw.startsWith("+++") || raw.startsWith("---") || raw.startsWith("\\")) {
      out.push({ text: raw, kind: "meta", line: null });
    } else if (raw.startsWith("+")) {
      out.push({ text: raw, kind: "add", line: next++ });
    } else if (raw.startsWith("-")) {
      // A removed line has no place in the new file; it points at where it was cut.
      out.push({ text: raw, kind: "del", line: next });
    } else {
      out.push({ text: raw, kind: "ctx", line: next++ });
    }
  }
  return out;
}

/** What a comment on one diff line adds to the message for the agent. */
export function lineComment(path: string, l: DiffLine, comment: string) {
  const where = l.line === null ? path : `${path}:${l.line}`;
  const what = l.kind === "del" ? "removed line" : "line";
  return `On ${what} \`${where}\`:\n> ${l.text.slice(1)}\n\n${comment.trim()}`;
}
