import { type RefObject, useEffect, useRef } from "react";

/** Closes a popover on a click outside it (and outside `keep`) and on Esc. Esc runs in the
 * capture phase so it does not also stop the reply. */
export function useDismiss(
  open: boolean,
  close: (byKey: boolean) => void,
  refs: RefObject<HTMLElement | null>[],
) {
  const fn = useRef(close);
  fn.current = close;
  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) => refs.some((r) => r.current?.contains(t as Node));
    const down = (e: PointerEvent) => {
      if (!inside(e.target)) fn.current(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      fn.current(true);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open, refs]);
}
