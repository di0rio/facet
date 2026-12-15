// Full-window view of an attached image. A modal <dialog>: the browser handles focus, Esc and
// giving focus back, and Esc on it never reaches the composer (where it would stop the reply).
// Only a click outside the image closes it, not one on the image.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { wrapTab } from "../lib/focus";
import { cx, reduceMotion } from "../lib/format";
import { t } from "../lib/i18n";
import { Icon } from "./Icon";

export function Lightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<"" | "open" | "closing">("");
  const [scale, setScale] = useState<number | null>(null);

  useEffect(() => {
    box.current?.showModal();
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setState("open")));
    return () => cancelAnimationFrame(raf);
  }, []);

  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    // Without the fade there is nothing to wait for.
    if (reduceMotion()) return box.current?.close();
    setState("closing");
    setTimeout(() => box.current?.close(), 140);
  };

  return createPortal(
    // Esc is the dialog's own `cancel`
    <dialog
      className={cx("lightbox", state)}
      ref={box}
      aria-label={name}
      onKeyDown={wrapTab}
      // Esc fires `cancel`: held back for the fade, then closed like the button does.
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClose={onClose}
      // The dialog fills the window, so a click on it and not on a child is a click on the backdrop.
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <img
        alt={name}
        src={src}
        className={scale ? "pixelated" : undefined}
        style={scale ? { width: `${scale}px` } : undefined}
        onLoad={(e) => {
          // A tiny paste would be a dot on screen: draw it larger, with crisp pixels.
          const img = e.currentTarget;
          const k = Math.floor(240 / Math.max(img.naturalWidth, img.naturalHeight, 1));
          if (k > 1) setScale(img.naturalWidth * k);
        }}
      />
      <div className="lightbox-cap">{name}</div>
      <button type="button" className="icon-btn lightbox-x" aria-label={t.common.close} onClick={close}>
        <Icon id="w-close" />
      </button>
    </dialog>,
    document.body,
  );
}
