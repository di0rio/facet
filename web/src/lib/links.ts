// Links must not navigate the app's only window away from the chat: web links go to the system
// browser (src/open.rs), anything else does nothing. The middle button (auxclick) would navigate too.
import { invoke } from "./api";

function onLink(e: MouseEvent) {
  const a = (e.target as Element | null)?.closest?.("a[href]");
  if (!(a instanceof HTMLAnchorElement)) return;
  e.preventDefault();
  if (e.type === "auxclick" && e.button !== 1) return;
  if (/^(https?:|mailto:)/i.test(a.getAttribute("href") ?? "")) invoke("open_url", { url: a.href }).catch(() => {});
}

export function startLinks() {
  document.addEventListener("click", onLink);
  document.addEventListener("auxclick", onLink);
  return () => {
    document.removeEventListener("click", onLink);
    document.removeEventListener("auxclick", onLink);
  };
}
