// Applies the saved agent's theme before the first paint, so the UI doesn't flash the
// default colors on launch. app.js handles everything else. (CSP forbids inline scripts.)
try {
  const agent = localStorage.getItem("facet.agent");
  if (["claude", "gemini", "codex", "grok", "cursor", "opencode"].includes(agent)) document.documentElement.dataset.agent = agent;
  // Interface switches (settings), applied now for the same reason.
  for (const key of ["glyphs", "mascot"]) {
    if (localStorage.getItem(`facet.${key}`) === "off") document.documentElement.dataset[key] = "off";
  }
} catch { /* no storage: the default theme from the HTML stays */ }
