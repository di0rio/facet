import { useEffect, useState } from "react";
import { useUi } from "../state/hooks";

export function Toast() {
  const toast = useUi((s) => s.toast);
  // The text stays while the toast fades out.
  const [text, setText] = useState("");
  useEffect(() => {
    if (toast) setText(toast.text);
  }, [toast]);
  return (
    <div className="toast" role="status" aria-live="polite" data-open={toast ? "" : undefined}>
      {text}
    </div>
  );
}
