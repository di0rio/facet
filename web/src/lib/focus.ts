// Where the keyboard goes when the control that had it is removed. Without this the focus falls
// back to the page, nothing shows it, and the next Tab starts from an unpredictable place.
import type { KeyboardEvent } from "react";
import { layout } from "../state/panes";

type Target = Element | null | undefined;

/** The natural start of a pane: its message box, or the section list while Settings covers it. */
export const paneHome = (key = layout.getState().focused) =>
  [...document.querySelectorAll<HTMLElement>(`.pane[data-key="${key}"] :is(#draft, .s-nav-item[aria-current])`)].find(
    (el) => el.checkVisibility(),
  );

/** After the next draw, gives the focus to the first of `to` that can take it, else to the
 * focused pane's start. Only when nothing has it: a control the user or another component already moved to is never robbed. */
export function focusIfLost(...to: (() => Target)[]) {
  // Two frames: a state set from a promise may only be drawn after the first.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const get of [...to, () => paneHome()]) {
        if (document.activeElement && document.activeElement !== document.body) return;
        const el = get();
        if (el instanceof HTMLElement && el.isConnected) el.focus();
      }
    }),
  );
}

/** Keeps Tab inside a modal <dialog>: past its last control the browser goes through the page
 * itself before coming back, a stop where nothing shows the focus. */
export function wrapTab(e: KeyboardEvent<HTMLDialogElement>) {
  if (e.code !== "Tab") return; // WebKitGTK reports Shift+Tab with `key` "Unidentified"
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button, input")].filter((el) => el.checkVisibility());
  const [edge, next] = e.shiftKey ? [all[0], all.at(-1)] : [all.at(-1), all[0]];
  if (document.activeElement !== edge) return;
  e.preventDefault();
  next?.focus();
}
