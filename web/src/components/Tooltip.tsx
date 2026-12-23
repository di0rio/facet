// Tooltips for anything with a data-tip (mouse and keyboard; aria-disabled controls explain their
// phase here). One element for the whole window, driven by delegation, like a native toolbar.
import { useEffect, useRef } from "react";

export function Tooltip() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    let timer = 0;
    let hiddenAt = 0;
    // The tip's owner can go away under it (a button that unmounts after its own click, a panel
    // that closes): no mouse or focus event says so, so while a tip shows its owner is checked.
    let watch = 0;
    const hide = () => {
      clearTimeout(timer);
      clearInterval(watch);
      if (!tip.hidden) hiddenAt = performance.now();
      tip.hidden = true;
    };
    const show = (el: HTMLElement, delay: number) => {
      clearTimeout(timer);
      // Moving from one tooltip to the next: no wait and no entrance.
      const warm = !tip.hidden || performance.now() - hiddenAt < 300;
      const watchOwner = () => {
        clearInterval(watch);
        watch = window.setInterval(() => {
          if (!el.isConnected || !el.checkVisibility() || !el.dataset.tip) hide();
        }, 250);
      };
      timer = window.setTimeout(
        () => {
          if (!el.isConnected || !el.dataset.tip) return;
          tip.classList.toggle("instant", warm);
          tip.textContent = el.dataset.tip;
          // Measure from the left edge so a long tip isn't wrapped by its previous position.
          tip.style.left = "0px";
          tip.hidden = false;
          const r = el.getBoundingClientRect();
          // offset* because the entrance animation scales the tip (.96) and would skew its rect.
          const left = Math.max(
            8,
            Math.min(r.left + r.width / 2 - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8),
          );
          // Beside a rail tile: under it, the tip covered the next project.
          if (el.closest(".rail")) {
            tip.style.left = `${r.right + 8}px`;
            tip.style.top = `${r.top + r.height / 2 - tip.offsetHeight / 2}px`;
            tip.dataset.side = "right";
            return watchOwner();
          }
          const above = r.top - tip.offsetHeight - 8;
          tip.style.left = `${left}px`;
          tip.style.top = `${above > 8 ? above : r.bottom + 8}px`;
          tip.dataset.side = above > 8 ? "above" : "below";
          watchOwner();
        },
        warm ? 0 : delay,
      );
    };
    const tipOf = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]") ?? null;
    const over = (e: Event) => {
      const el = tipOf(e);
      el ? show(el, 350) : hide();
    };
    // Keyboard focus only: WebKitGTK focuses a clicked button, and the tip would pop up after the
    // mousedown had just hidden it.
    const focus = (e: Event) => {
      const el = tipOf(e);
      el && (e.target as Element).matches(":focus-visible") ? show(el, 0) : hide();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    document.addEventListener("mouseover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("mouseleave", hide);
    document.addEventListener("mousedown", hide);
    document.addEventListener("keydown", key);
    return () => {
      hide();
      document.removeEventListener("mouseover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("mouseleave", hide);
      document.removeEventListener("mousedown", hide);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return <div className="tip" ref={ref} role="tooltip" hidden />;
}
