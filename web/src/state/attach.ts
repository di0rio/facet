// Attachments: { name, mime, size, data (base64), kind }. They only live until the message is
// sent; the agent gets them as content blocks (see src/attach.rs). And "@" mentions: project files
// read at send time.
import { invoke } from "../lib/api";
import { MB } from "../lib/format";
import { t } from "../lib/i18n";
import { attachError } from "./actions";
import { type Attachment, getPane, setPane } from "./panes";
import { signal } from "./signals";

const MAX_FILES = 10;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
// A file dragged from the Linux file manager arrives with an empty `type`: the extension decides.
const IMAGE_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};
const TEXT_EXT = new Set(
  "txt md json csv tsv log xml yaml yml toml ini html css js mjs ts tsx jsx py rs go java c h cpp hpp cs rb php sh sql swift kt".split(
    " ",
  ),
);
// The picker shows only what classify() takes, instead of refusing it after the pick.
export const ACCEPT = [...IMAGE_TYPES, ".pdf", "text/*", ...[...TEXT_EXT].map((e) => `.${e}`)].join(",");
export const MENTION_MAX = 100 * 1024; // keep in sync with MENTION_MAX in src/workspace.rs

// The kind and size limit for a file, or null when its type is not accepted.
function classify(file: File) {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const image = IMAGE_TYPES.includes(file.type)
    ? file.type
    : !file.type && Object.hasOwn(IMAGE_EXT, ext)
      ? IMAGE_EXT[ext]
      : null;
  if (image) return { kind: "image", max: 5 * MB, mime: image };
  if (file.type === "application/pdf" || ext === "pdf") return { kind: "pdf", max: 10 * MB };
  if (file.type.startsWith("text/") || file.type === "application/json" || TEXT_EXT.has(ext)) {
    return { kind: "text", max: MB };
  }
  return null;
}

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export async function addFiles(key: number, files: File[]) {
  const errors: string[] = [];
  const read: Attachment[] = [];
  for (const file of files) {
    const c = classify(file);
    if (!c) errors.push(t.app.badType({ name: file.name }));
    else if (file.size > c.max) errors.push(t.app.tooBig({ name: file.name, mb: c.max / MB }));
    else {
      try {
        const mime =
          c.kind === "text" ? file.type || "text/plain" : c.kind === "pdf" ? "application/pdf" : (c.mime ?? file.type);
        read.push({
          name: file.name || t.app.pasted,
          mime,
          size: file.size,
          data: await readBase64(file),
          kind: c.kind,
        });
      } catch {
        errors.push(t.app.readFailed({ name: file.name }));
      }
    }
  }
  // Joined with the tray as it is now, not as it was before the reads: another drop may have
  // landed meanwhile, or a send emptied it.
  const now = getPane(key)?.attached ?? [];
  const room = Math.max(0, MAX_FILES - now.length);
  if (read.length > room) errors.push(t.app.maxFiles({ n: MAX_FILES }));
  if (read.length && room) setPane(key, { attached: [...now, ...read.slice(0, room)] });
  if (errors.length) attachError(key, [...new Set(errors)].join(" "));
}

export async function addMention(key: number, path: string) {
  const p = getPane(key);
  if (!p || p.mentions.some((m) => m.path === path)) return;
  let size = 0;
  try {
    size = await invoke<number>("ws_stat", { dir: p.dir, path });
  } catch (e) {
    return attachError(key, `${path}: ${e}`);
  }
  const now = getPane(key);
  if (!now || now.mentions.some((m) => m.path === path)) return;
  setPane(key, { mentions: [...now.mentions, { path, size, big: size > MENTION_MAX }] });
  signal(key, "focusDraft");
}
