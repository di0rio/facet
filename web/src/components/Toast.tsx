import { useState } from "react";
import { useUi } from "../state/hooks";

export function Toast() {
  const toast = useUi((s) => s.toast);
  // The text stays while the toast fades out. Set during render, not in an effect, so a new toast
  // never shows the old text for a frame.
  const [text, setText] = useState("");
  if (toast && toast.text !== text) setText(toast.text);
  return (
    <>
      <div className="toast" aria-hidden="true" data-open={toast ? "" : undefined}>
        {text}
      </div>
      {/* The live region is always in the tree: one that appears with its text (visibility,
          hidden) is often not announced at all. */}
      <div className="sr-only" role="status">
        {toast?.text ?? ""}
      </div>
    </>
  );
}
