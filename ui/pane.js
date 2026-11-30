// Split panes: each extra pane is this same page in an iframe (index.html?pane=N), so every
// pane keeps its own chat state and its own agent theme without app.js knowing about panes.
// Runs first, before theme.js and app.js. (CSP forbids inline scripts.)
"use strict";

(() => {
  const n = Number(new URLSearchParams(location.search).get("pane"));
  if (!n || window.parent === window) return;
  const root = document.documentElement;
  root.dataset.pane = String(n);
  // One glyph field and one mascot per window: the main pane has them.
  root.dataset.glyphs = "off";
  root.dataset.mascot = "off";

  // Tauri sets up its IPC bridge in the top page only; the pane borrows it. Listeners are
  // kept so a closed pane stops reacting: a leftover "done" could still send its queue.
  const real = window.parent.__TAURI__;
  const off = [];
  const listen = (...args) => {
    const p = real.event.listen(...args);
    off.push(p);
    return p;
  };
  window.__TAURI__ = { ...real, event: { ...real.event, listen } };
  window.facetPane = {
    index: n,
    dispose() {
      for (const p of off.splice(0)) p.then((f) => f()).catch(() => {});
    },
  };
  addEventListener("pagehide", () => window.facetPane.dispose());
})();
