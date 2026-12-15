// Opens the composer's suggestions above or below it, wherever there is more room, and never taller
// than that room: a long list scrolls inside the menu instead of running off the window.
export function placeMenu(menu: HTMLElement, wrap: HTMLElement, cap: number) {
  const r = wrap.getBoundingClientRect();
  const above = r.top - 14;
  const below = innerHeight - r.bottom - 14;
  const up = menu.scrollHeight + 2 <= above || above >= below;
  menu.classList.toggle("down", !up);
  menu.style.maxHeight = `${Math.max(96, Math.min(cap, (up ? above : below) - 10))}px`;
}
