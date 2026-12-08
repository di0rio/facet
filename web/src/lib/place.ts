// Opens a popover above or below its control, wherever there is more room, and never taller than
// that room: a long list scrolls inside the menu instead of running off the window. `wrap` is the
// menu's positioned parent; `trigger` (optional) is where it grows from.
export function placeMenu(menu: HTMLElement, wrap: HTMLElement, trigger: HTMLElement | null, cap = 360) {
  const r = wrap.getBoundingClientRect();
  const above = r.top - 14;
  const below = innerHeight - r.bottom - 14;
  const up = menu.scrollHeight + 2 <= above || above >= below;
  menu.classList.toggle("down", !up);
  menu.style.maxHeight = `${Math.max(96, Math.min(cap, (up ? above : below) - 10))}px`;
  // Sideways too: a menu anchored to a control near the window's edge is nudged back inside.
  const left = r.left + menu.offsetLeft;
  const dx = Math.max(8 - left, Math.min(0, innerWidth - 8 - (left + menu.offsetWidth)));
  menu.style.translate = dx ? `${dx}px 0` : "";
  if (trigger) {
    menu.style.transformOrigin = `${trigger.offsetLeft + trigger.offsetWidth / 2 - menu.offsetLeft - dx}px ${up ? 100 : 0}%`;
  }
}
