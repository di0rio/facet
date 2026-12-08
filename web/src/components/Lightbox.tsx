// Full-window view of an attached image. Esc and clicks close it; Esc must not reach the composer,
// where it would stop the reply.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "../lib/format";

export function Lightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"" | "open" | "closing">("");
  const [scale, setScale] = useState<number | null>(null);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setState("open")));
    return () => {
      cancelAnimationFrame(raf);
      back?.focus?.({ preventScroll: true });
    };
  }, []);

  const close = () => {
    setState("closing");
    setTimeout(onClose, 160);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  });

  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes it (handler above)
    <div
      className={cx("lightbox", state)}
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onClick={close}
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
    </div>,
    document.body,
  );
}
