// Applies the saved palette before the first paint, so light-palette users don't see a
// dark flash on launch. app.js handles everything else.
try {
  const palette = localStorage.getItem("facet.palette");
  if (palette) document.documentElement.dataset.palette = palette;
} catch { /* no storage: the default palette from the HTML stays */ }
