// Applies the saved agent's theme before the first paint, so the UI doesn't flash the default
// colors on launch. Loaded as its own module in <head>, ahead of the app bundle.
const AGENTS = ["claude", "gemini", "codex", "grok", "cursor", "opencode"];
try {
  // A pet picked in Settings wins over the agent: it fixes the pet and its colors.
  const pet = localStorage.getItem("facet.pet");
  const agent = pet && AGENTS.includes(pet) ? pet : localStorage.getItem("facet.agent");
  if (agent && AGENTS.includes(agent)) document.documentElement.dataset.agent = agent;
  // Interface switches (settings), applied now for the same reason.
  for (const key of ["glyphs", "mascot", "homeCards"]) {
    if (localStorage.getItem(`facet.${key}`) === "off") document.documentElement.dataset[key] = "off";
  }
} catch {
  /* no storage: the default theme from the HTML stays */
}
