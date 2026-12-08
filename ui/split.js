// Split view: several conversations side by side. The main page is the first pane (key 0);
// every other pane is index.html?pane=N in an iframe (see pane.js), with its own chat state.
// The layout is a binary tree of splits. Panes are positioned absolutely from it and never
// moved in the DOM, because moving an iframe reloads it.
"use strict";

(() => {
  const MAX = 4;
  const pane = window.facetPane;
  // ABNT2 keyboards have the backslash key next to Z, which reports IntlBackslash.
  const isSplitKey = (e) => e.code === "Backslash" || e.code === "IntlBackslash";

  // ---------- Inside a pane: the main page drives it through these.
  if (pane) {
    const host = window.parent.facetSplit;
    pane.openId = () => openId;
    pane.open = (id) => openConv(id);
    pane.fresh = () => newChat();
    pane.focus = () => draft.focus({ preventScroll: true });
    // The pane header is the title bar without the window's tools; it must not drag the window.
    for (const el of document.querySelectorAll("[data-tauri-drag-region]")) el.removeAttribute("data-tauri-drag-region");
    $("#pane-close").hidden = false;
    $("#pane-close").addEventListener("click", () => host.close(pane.index));
    $("#split-btn").addEventListener("click", () => host.autoSplit());
    const mark = () => host.focus(pane.index, false);
    document.addEventListener("pointerdown", mark, true);
    document.addEventListener("focusin", mark);
    // Window-wide shortcuts belong to the main page (search, sidebar, settings, panes).
    addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        e.stopImmediatePropagation();
        return host.autoSplit();
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (isSplitKey(e) || k === "w") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (k === "w") host.close(pane.index);
        else host.split(pane.index, e.shiftKey ? "col" : "row", "after");
      } else if (!e.shiftKey && (k === "k" || k === "b" || k === ",")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.parent.document.dispatchEvent(new window.parent.KeyboardEvent("keydown", { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, bubbles: true }));
      }
    }, true);
    return;
  }

  // ---------- The main page.
  const split = $("#split");
  const head = main.querySelector(".pane-head");
  const frames = new Map(); // pane key -> iframe
  let tree = { leaf: 0 };
  let focused = 0;
  let nextKey = 1;
  const dividers = new Map(); // split node -> element
  const ring = make("div", "pane-ring");

  const elOf = (key) => (key === 0 ? main : frames.get(key));
  const api = (key) => frames.get(key)?.contentWindow?.facetPane;
  const leaves = (n = tree) => (n.leaf !== undefined ? [n.leaf] : [...leaves(n.a), ...leaves(n.b)]);

  function parentOf(key, n = tree, up = null) {
    if (n.leaf === key) return { node: n, up };
    if (n.leaf !== undefined) return null;
    return parentOf(key, n.a, n) ?? parentOf(key, n.b, n);
  }

  // Fractions of the split area, so a window resize needs no work.
  function place(n, x, y, w, h, used) {
    n.box = { x, y, w, h };
    if (n.leaf !== undefined) {
      const s = elOf(n.leaf).style;
      s.left = `${x * 100}%`;
      s.top = `${y * 100}%`;
      s.width = `${w * 100}%`;
      s.height = `${h * 100}%`;
      return;
    }
    used.add(n);
    let d = dividers.get(n);
    if (!d) {
      d = make("div", "split-div");
      d.setAttribute("role", "separator");
      d.setAttribute("aria-label", t.split.resize);
      d.tabIndex = 0;
      grab(d, n);
      dividers.set(n, d);
      split.append(d);
    }
    d.dataset.dir = n.dir;
    d.setAttribute("aria-orientation", n.dir === "row" ? "vertical" : "horizontal");
    d.setAttribute("aria-valuenow", String(Math.round(n.ratio * 100)));
    if (n.dir === "row") {
      const wa = w * n.ratio;
      Object.assign(d.style, { left: `${(x + wa) * 100}%`, top: `${y * 100}%`, height: `${h * 100}%`, width: "" });
      place(n.a, x, y, wa, h, used);
      place(n.b, x + wa, y, w - wa, h, used);
    } else {
      const ha = h * n.ratio;
      Object.assign(d.style, { top: `${(y + ha) * 100}%`, left: `${x * 100}%`, width: `${w * 100}%`, height: "" });
      place(n.a, x, y, w, ha, used);
      place(n.b, x, y + ha, w, h - ha, used);
    }
  }

  function layout() {
    const on = tree.leaf === undefined;
    split.classList.toggle("on", on);
    const used = new Set();
    if (on) place(tree, 0, 0, 1, 1, used);
    else for (const p of ["left", "top", "width", "height"]) main.style[p] = "";
    for (const [n, d] of dividers) if (!used.has(n)) { d.remove(); dividers.delete(n); }
    markFocus();
  }

  function markFocus() {
    const on = tree.leaf === undefined;
    ring.hidden = !on;
    if (!on) return;
    const box = parentOf(focused)?.node.box;
    if (!box) return;
    Object.assign(ring.style, { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` });
  }

  function focus(key, moveFocus = true) {
    if (!elOf(key)) return;
    focused = key;
    markFocus();
    if (!moveFocus) return;
    if (key === 0) draft.focus({ preventScroll: true });
    else { frames.get(key).focus(); api(key)?.focus(); }
  }

  // Splits pane `key`: the new pane goes "before" (left/top) or "after" it. `id` opens a chat in it.
  function doSplit(key, dir, side, id) {
    if (leaves().length >= MAX) return toast(t.split.full);
    const at = parentOf(key);
    if (!at) return;
    const k = nextKey++;
    const frame = make("iframe", "pane-frame");
    frame.title = t.common.newChat;
    frame.src = `index.html?pane=${k}`;
    if (id) frame.dataset.open = id;
    frame.addEventListener("load", () => {
      // Read at load: a restore may set what this pane opens after it was created.
      if (frame.dataset.open) api(k)?.open(frame.dataset.open);
      if (focused === k) api(k)?.focus();
      save();
    }, { once: true });
    frames.set(k, frame);
    split.append(frame);
    const fresh = { leaf: k };
    const old = { leaf: key };
    const node = at.node;
    delete node.leaf;
    Object.assign(node, { dir, ratio: 0.5, a: side === "before" ? fresh : old, b: side === "before" ? old : fresh });
    focused = k;
    layout();
    return k;
  }

  function close(key) {
    if (key === 0) return;
    const at = parentOf(key);
    if (!at?.up) return;
    const sibling = at.up.a === at.node ? at.up.b : at.up.a;
    for (const p of ["dir", "ratio", "a", "b", "box"]) delete at.up[p];
    Object.assign(at.up, sibling);
    const frame = frames.get(key);
    // Its conversation keeps running in Rust if it was answering; only the view goes.
    frame.contentWindow?.facetPane?.dispose();
    frame.remove();
    window.facetPaneState?.(key, null, "");
    frames.delete(key);
    if (!elOf(focused)) focused = leaves()[0];
    layout();
    focus(focused);
    save();
  }

  // Which pane shows conversation `id`, if any.
  function paneOf(id) {
    if (openId === id) return 0;
    for (const k of frames.keys()) if (api(k)?.openId() === id) return k;
    return null;
  }

  // Opens `id` in pane `key`, or brings forward the pane that already shows it: two views of
  // one conversation would fight over its events.
  function openIn(key, id) {
    const shown = paneOf(id);
    if (shown !== null) return focus(shown);
    focus(key);
    if (key === 0) openConv(id);
    else api(key)?.open(id);
  }

  // Ctrl+T (not Ctrl+Alt+T: most Linux desktops open a terminal with it): one more pane per
  // press. The biggest pane splits along its longer side, so 2 sit side by side and 4 end up
  // as a grid.
  function autoSplit(id) {
    const keys = leaves();
    if (keys.length >= MAX) return toast(t.split.full);
    let best = keys[0];
    let area = -1;
    for (const k of keys) {
      const r = elOf(k).getBoundingClientRect();
      if (r.width * r.height > area) { area = r.width * r.height; best = k; }
    }
    const r = elOf(best).getBoundingClientRect();
    doSplit(best, r.width >= r.height ? "row" : "col", "after", id);
  }
  // ---------- Reopening the app puts the panes, their sizes and their chats back.
  const ser = (n) => (n.leaf !== undefined
    ? { c: (n.leaf === 0 ? openId : api(n.leaf)?.openId?.() ?? frames.get(n.leaf)?.dataset.open) || null }
    : { dir: n.dir, ratio: n.ratio, a: ser(n.a), b: ser(n.b) });
  let restoring = false;
  function save() {
    if (!restoring) store.set("facet.layout", JSON.stringify(ser(tree)));
  }
  function restore() {
    let saved;
    try { saved = JSON.parse(store.get("facet.layout") || "null"); } catch { return; }
    if (!saved) return;
    restoring = true;
    const build = (n, key) => {
      if (n.c !== undefined) {
        if (!n.c) return;
        if (key === 0) openConv(n.c).catch(() => {});
        else frames.get(key).dataset.open = n.c;
        return;
      }
      const k = doSplit(key, n.dir, "after");
      const node = parentOf(key).up;
      if (node) node.ratio = Math.min(0.85, Math.max(0.15, Number(n.ratio) || 0.5));
      build(n.a, key);
      build(n.b, k);
    };
    try { build(saved, 0); } catch { /* a layout from an older version: start clean */ }
    layout();
    focus(0, false);
    restoring = false;
  }
  window.facetSaveLayout = save;

  window.facetSplit = { split: doSplit, close, focus, autoSplit };

  // ---------- Dividers
  function grab(d, n) {
    d.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      d.setPointerCapture(e.pointerId);
      split.classList.add("dragging");
      split.dataset.dir = n.dir;
      const r = split.getBoundingClientRect();
      const move = (ev) => {
        const b = n.box;
        const f = n.dir === "row"
          ? ((ev.clientX - r.left) / r.width - b.x) / b.w
          : ((ev.clientY - r.top) / r.height - b.y) / b.h;
        n.ratio = Math.min(0.85, Math.max(0.15, f));
        layout();
      };
      const up = () => {
        split.classList.remove("dragging");
        d.removeEventListener("pointermove", move);
        d.removeEventListener("pointerup", up);
        d.removeEventListener("pointercancel", up);
        save();
      };
      d.addEventListener("pointermove", move);
      d.addEventListener("pointerup", up);
      d.addEventListener("pointercancel", up);
    });
    d.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      n.ratio = Math.min(0.85, Math.max(0.15, n.ratio + step * 0.05));
      layout();
      save();
    });
  }

  // ---------- Main page's own pane: focus, header and controls
  main.addEventListener("pointerdown", () => focus(0, false), true);
  main.addEventListener("focusin", () => focus(0, false));
  split.append(ring);
  ring.hidden = true;
  // In a split the window's title bar is shared, so the main pane gets its own header.
  const tbTitleEl = $(".tb-title");
  const tbProjectEl = $("#tb-project");
  const mirror = () => {
    head.querySelector(".ph-title").textContent = tbTitleEl.textContent;
    const p = head.querySelector(".ph-project");
    p.textContent = tbProjectEl.hidden ? "" : tbProjectEl.textContent;
  };
  new MutationObserver(mirror).observe(tbTitleEl, { childList: true, characterData: true, subtree: true });
  new MutationObserver(mirror).observe(tbProjectEl, { childList: true, characterData: true, subtree: true, attributes: true });
  mirror();

  $("#split-btn").addEventListener("click", () => autoSplit());
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "t") {
      e.preventDefault();
      return autoSplit();
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (isSplitKey(e)) {
      e.preventDefault();
      doSplit(focused, e.shiftKey ? "col" : "row", "after");
    } else if (!e.shiftKey && e.key.toLowerCase() === "w" && focused !== 0) {
      e.preventDefault();
      close(focused);
    }
  });

  // ---------- Sidebar: rows and "New chat" act on the focused pane.
  let dragged = false; // the click that ends a drag must not also open the row
  convListEl.addEventListener("click", (e) => {
    const row = e.target.closest(".conv");
    if (!row || !e.target.closest(".conv-main") || e.target.closest("[data-act], input")) return;
    if (dragged) {
      dragged = false;
      e.stopPropagation();
      return;
    }
    const shown = paneOf(row.dataset.id);
    // Ctrl+click opens the chat in a new pane, like a link in a new tab.
    if ((e.ctrlKey || e.metaKey) && shown === null) {
      e.stopPropagation();
      return autoSplit(row.dataset.id);
    }
    if (focused === 0 && (shown === null || shown === 0)) return; // app.js opens it as always
    e.stopPropagation();
    openIn(focused, row.dataset.id);
  }, true);
  $("#sidebar").addEventListener("click", (e) => {
    if (focused === 0 || !e.target.closest("#new-chat")) return;
    e.stopPropagation();
    focus(focused);
    api(focused)?.fresh();
  }, true);

  // ---------- Drag a conversation from the sidebar onto a pane: the edges split, the middle
  // opens it there. A layer over the panes takes the pointer, since iframes would swallow it.
  const layer = make("div", "split-drop");
  const zone = make("div", "split-zone");
  const zoneLabel = make("span", "split-zone-label");
  zone.append(zoneLabel);
  layer.append(zone);
  const ghost = make("div", "split-ghost glass");

  function target(x, y) {
    const r = split.getBoundingClientRect();
    const fx = (x - r.left) / r.width;
    const fy = (y - r.top) / r.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
    const boxes = tree.leaf !== undefined ? [{ key: tree.leaf, box: { x: 0, y: 0, w: 1, h: 1 } }]
      : leaves().map((key) => ({ key, box: parentOf(key).node.box }));
    const hit = boxes.find(({ box: b }) => fx >= b.x && fx <= b.x + b.w && fy >= b.y && fy <= b.y + b.h);
    if (!hit) return null;
    const b = hit.box;
    const lx = (fx - b.x) / b.w;
    const ly = (fy - b.y) / b.h;
    const edges = { left: lx, right: 1 - lx, top: ly, bottom: 1 - ly };
    const [edge, dist] = Object.entries(edges).sort((p, q) => p[1] - q[1])[0];
    const side = dist < 0.28 && leaves().length < MAX ? edge : "center";
    const z = { ...b };
    if (side === "left") z.w = b.w / 2;
    if (side === "right") { z.w = b.w / 2; z.x = b.x + b.w / 2; }
    if (side === "top") z.h = b.h / 2;
    if (side === "bottom") { z.h = b.h / 2; z.y = b.y + b.h / 2; }
    return { key: hit.key, side, z };
  }

  function drop(id, hit) {
    if (hit.side === "center") return openIn(hit.key, id);
    const shown = paneOf(id);
    if (shown !== null) return focus(shown);
    const dir = hit.side === "left" || hit.side === "right" ? "row" : "col";
    doSplit(hit.key, dir, hit.side === "left" || hit.side === "top" ? "before" : "after", id);
  }

  convListEl.addEventListener("pointerdown", (e) => {
    const rowMain = e.target.closest(".conv-main");
    if (e.button !== 0 || !rowMain || e.target.closest("[data-act], input")) return;
    const row = rowMain.closest(".conv");
    const id = row.dataset.id;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let active = false;
    let hit = null;
    const move = (ev) => {
      if (!active) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        active = true;
        try { rowMain.setPointerCapture(ev.pointerId); } catch { /* the layer still takes the pointer */ }
        ghost.textContent = row.querySelector(".conv-title")?.textContent ?? "";
        document.body.append(ghost);
        split.append(layer);
        split.classList.add("dropping");
      }
      // Kept inside the window: near the right edge it would be cut off.
      const gx = Math.min(ev.clientX + 12, innerWidth - ghost.offsetWidth - 8);
      ghost.style.transform = `translate(${gx}px, ${ev.clientY + 10}px)`;
      hit = target(ev.clientX, ev.clientY);
      zone.hidden = !hit;
      if (!hit) return;
      Object.assign(zone.style, { left: `${hit.z.x * 100}%`, top: `${hit.z.y * 100}%`, width: `${hit.z.w * 100}%`, height: `${hit.z.h * 100}%` });
      zoneLabel.textContent = hit.side === "center" ? t.split.openHere : t.split.split;
    };
    const end = (ev) => {
      rowMain.removeEventListener("pointermove", move);
      rowMain.removeEventListener("pointerup", end);
      rowMain.removeEventListener("pointercancel", end);
      if (!active) return;
      dragged = true;
      setTimeout(() => { dragged = false; }, 0); // no click follows a drag that ended off the row
      ghost.remove();
      layer.remove();
      split.classList.remove("dropping");
      if (ev.type === "pointerup" && hit) drop(id, hit);
    };
    rowMain.addEventListener("pointermove", move);
    rowMain.addEventListener("pointerup", end);
    rowMain.addEventListener("pointercancel", end);
  });
  document.fonts.ready.then(restore);
})();
