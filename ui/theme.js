// Applies the saved agent's theme before the first paint, so the UI doesn't flash the
// default colors on launch. app.js handles everything else. (CSP forbids inline scripts.)
try {
  const agents = ["claude", "gemini", "codex", "grok", "cursor", "opencode"];
  // A pet picked in Settings wins over the agent: it fixes the pet and its colors (app.js, applyLook).
  const pet = localStorage.getItem("facet.pet");
  const agent = agents.includes(pet) ? pet : localStorage.getItem("facet.agent");
  if (agents.includes(agent)) document.documentElement.dataset.agent = agent;
  // Interface switches (settings), applied now for the same reason.
  for (const key of ["glyphs", "mascot", "outfits"]) {
    if (localStorage.getItem(`facet.${key}`) === "off") document.documentElement.dataset[key] = "off";
  }
} catch { /* no storage: the default theme from the HTML stays */ }
