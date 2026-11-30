// Native <select> opens the toolkit's own list (GTK on Linux), which looks nothing like the app.
// facetSelect() keeps the <select> as the source of truth (value, options, "change") and puts the
// app's glass menu in front of it, so code that reads or fills the select does not change.
// Uses globals from app.js ($, make).
"use strict";

function facetSelect(sel) {
  const wrap = make("span", "fsel-wrap");
  sel.replaceWith(wrap);
  sel.classList.add("fsel-native");
  sel.tabIndex = -1;
  sel.setAttribute("aria-hidden", "true");

  const btn = make("button", "fsel");
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "listbox");
  btn.setAttribute("aria-expanded", "false");
  if (sel.hasAttribute("aria-label")) btn.setAttribute("aria-label", sel.getAttribute("aria-label"));
  const label = make("span", "fsel-label");
  btn.append(label);
  btn.insertAdjacentHTML("beforeend", '<svg class="chev"><use href="#i-chevron"/></svg>');
  wrap.append(sel, btn);

  // On <body> and fixed: settings cards clip their overflow, and a menu inside would be cut.
  const menu = make("div", "menu glass fsel-menu");
  menu.setAttribute("role", "listbox");
  document.body.append(menu);

  const sync = () => {
    label.textContent = sel.selectedOptions[0]?.textContent ?? "";
    btn.toggleAttribute("disabled", sel.disabled);
  };
  // The options are refilled by renderAll and the value set right after, in the same task.
  new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true });
  sel.addEventListener("change", sync);
  sync();

  const items = () => [...menu.querySelectorAll(".menu-item")];
  const isOpen = () => menu.hasAttribute("data-open");

  function close(focus = false) {
    if (!isOpen()) return;
    menu.removeAttribute("data-open");
    btn.setAttribute("aria-expanded", "false");
    if (focus) btn.focus({ preventScroll: true });
  }

  function open() {
    menu.replaceChildren(...[...sel.options].map((o) => {
      const it = make("button", "menu-item");
      it.type = "button";
      it.setAttribute("role", "option");
      it.setAttribute("aria-pressed", String(o.selected));
      it.setAttribute("aria-selected", String(o.selected));
      it.dataset.value = o.value;
      it.append(make("span", "", o.textContent));
      it.insertAdjacentHTML("beforeend", '<svg class="tick"><use href="#i-check"/></svg>');
      return it;
    }));
    const r = btn.getBoundingClientRect();
    menu.style.minWidth = `${Math.max(r.width, 160)}px`;
    menu.setAttribute("data-open", "");
    btn.setAttribute("aria-expanded", "true");
    // Below the trigger, right edges aligned; above it when the window has no room below.
    const h = menu.offsetHeight;
    const w = menu.offsetWidth;
    const below = innerHeight - r.bottom > h + 12;
    menu.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
    menu.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;
    menu.style.transformOrigin = below ? "100% 0" : "100% 100%";
    (items().find((i) => i.getAttribute("aria-pressed") === "true") ?? items()[0])?.focus({ preventScroll: true });
  }

  function pick(it) {
    if (sel.value !== it.dataset.value) {
      sel.value = it.dataset.value;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    close(true);
  }

  btn.addEventListener("click", () => (isOpen() ? close() : open()));
  btn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      open();
    }
  });
  menu.addEventListener("click", (e) => {
    const it = e.target.closest(".menu-item");
    if (it) pick(it);
  });
  menu.addEventListener("keydown", (e) => {
    const list = items();
    const i = list.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // Esc closes the menu, not the settings behind it
      close(true);
    } else if (e.key === "Tab") {
      close();
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (isOpen() && !menu.contains(e.target) && !btn.contains(e.target)) close();
  });
  // A fixed menu would float away from its trigger when the settings scroll.
  document.addEventListener("scroll", (e) => { if (isOpen() && !menu.contains(e.target)) close(); }, true);
  addEventListener("blur", () => close());
}

for (const sel of document.querySelectorAll("#settings select")) facetSelect(sel);
