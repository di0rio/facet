# DESIGN.md · Facet

> If this file and the code disagree, the code wins until the person decides. Note the conflict under Open questions.

## Product

Desktop client (Tauri: Linux, Windows, macOS best effort) that replaces the Claude desktop app for daily use. One window to chat with Claude, Codex, Gemini, Grok, Cursor and OpenCode through their official CLIs, each on its owner's paid plan. Used at a desk, in long sessions, often next to an editor.

Main job of the most-used screen: talk to an agent and read its answer, in Chat (lean, cheap context) or Código (agent works in a project folder and asks before running tools).

Next feature: **split view**, several conversations visible on the same screen, so Facet becomes a drop-in replacement for running several agent sessions side by side in a tiled terminal.

## Audience and voice

Developers who already use agent CLIs (the owner and friends). Comfortable with branches, worktrees, tokens and plan limits. UI is English by default, Brazilian Portuguese in Settings; short, plain labels, no marketing tone. Dates and numbers follow `LOCALE_TAG` (`web/src/lib/i18n.ts`).

## Mood

Words: glass, prismatic, calm (assumed: taken from obsidian-prism, not said in these words). Never like: "feio, longe do prism" (the egui version); a raw terminal (monospace everywhere, flat colours); a generic chat app.

## Brand

- Look: as close as possible to [obsidian-prism](https://github.com/RMvdesi/obsidian-prism). Values only (prism is GPL-3.0); measurements in `docs/ANALISE-PRISM.md`.
- Logo: "CD" mark (`icons/`).
- Colour: dark only, tinted per agent through `data-agent` (`--bg`, `--primary`, `--rim-*`, registered with `@property`, 400 ms fade). Tokens derived with `color-mix` (`--fg-2/3/4`, `--hover`).
- Material: glass `blur(16px) saturate(140%)`, 1 px borders with inner highlight, prism rim on the composer (135°, blue/purple/red) with a light that follows the mouse.
- Type: Inter (UI, 14px/1.45 body), Instrument Serif (greeting and headings).
- Motion: `--ease` `cubic-bezier(.22,1,.36,1)`, `--spring` `cubic-bezier(.34,1.4,.64,1)`, press `scale(.92/.985)`.
- Character: glyph field background (`web/src/lib/glyphs.ts`) on the home screen, one pixel-art mascot per agent (`web/src/lib/mascot.ts`).

## References

- **obsidian-prism** — take: palettes, glass, thin borders, radii, the vial, motion curves, mascots; avoid: copying its code or sprites (GPL).
- **Tiled terminal with 4 Claude Code sessions** (friend's screenshot, 2×2) — take: free splits (split any pane horizontally or vertically, drag the divider to resize); a status bar per pane (model, context, effort, 5h usage, branch, cost); terminal density (more conversation per pane); a title per pane with agent and folder; avoid: the raw terminal look (keep glass, prism rim and Inter).
- **Claude desktop split** (drag "New session" onto a conversation, a blue drop zone shows where it lands) — take: drag-to-split inside the chat; avoid: the fixed right side panel (Environment, Context, Changes) per pane: that information goes in the pane's status bar.

## Constraints

- Webview is WebKitGTK on Linux: test every effect in the real app, not only in a browser.
- CSP `default-src 'self'`: no inline `<style>`, `style="..."` or inline scripts; dynamic styles only via `element.style`.
- React + TypeScript in `web/`, built by Vite to `dist/`; prism's CSS kept as is in `web/src/styles/`, Tailwind (prefix `tw:`) only in new code.
- Platform first (Modern Web Guidance): `<dialog>` for modals, container queries for pane-sized layout, standard CSS before `-webkit-` fallbacks, IME-safe Enter.
- `prefers-reduced-motion` respected (glyphs static, no springs).
- Never show invented data: no agent, empty state; no collector, "—".
- Split view: one glyph field per window (CPU); each pane has its own pet and is tinted by its own agent.

## Decisions log

- 2026-11-30 — Split view tints each pane with its own agent's colour instead of one theme for the window — four agents side by side must stay recognisable.
- 2026-11-30 — Split view shows pane info in a status bar, not in a side panel — keeps panes narrow enough for a 2×2 grid.
- 2026-11-30 — Split view adds no agent calls: status data comes from what the CLIs already report — splitting must not cost tokens by itself.
- 2026-11-30 — Split view: at most 4 panes; the sidebar opens a chat in the focused pane and dragging a chat onto a pane's edge splits it — the same gesture as the Claude desktop reference.
- 2026-11-30 — Only the main pane draws the glyph field; panes use 13px text and tighter padding — CPU, and more conversation per pane.
- 2026-12-08 — Each split pane has its own pet — the glyph field stays one per window (full-pane canvas); a 26×22 mascot is cheap.
- 2026-12-08 — Accepting a permission collapses the card to a one-line receipt (diff and command go); long diff lines wrap — a rewrite used to stretch the thread without end. The diff is not clipped by length: cutting both sides could hide a change past the cut.
- 2026-12-08 — Cursor is asked for a parameterized model picker (`parameterizedModelPicker`) — otherwise Grok's effort stays inside the model id and the effort slider has nothing to show.
- 2026-12-08 — Tool rows are pills (1px border, 28px tall) with an icon per action, the title and the time measured from the tool's own events — same shape as the reference the owner picked; a tool first seen already finished shows no time, never an invented one.
- 2026-12-08 — Only a running tool or subagent takes the agent's colour (icon, softly breathing); done goes grey, failed shows red in the icon and edge only, stopped goes dim — the busy one stands out in a long list, and a long red command no longer outshouts it.
- 2026-12-08 — Claude's Write gets its own icon (feather) apart from Edit (pencil); ACP agents only report "edit", so they keep the pencil for both.
- 2026-12-08 — Tools still running when a turn ends show as stopped, and the time keeps counting while a permission waits — the clock never runs forever, and it never pretends a tool finished.
- 2026-12-08 — A permission card takes the keyboard only from its own pane — with split panes, another pane's question pulled the keyboard away mid-sentence; that pane shows "needs" in the sidebar instead.
- 2026-12-09 — Seasonal outfits: one drawing per holiday, centred on any pet's head and picked by local date (Carnival and Easter follow the Easter date); a switch turns them off.
- 2026-12-09 — Pet animations are drawn at random from small pools (working: gear, bulb, question mark, keyboard; idle gestures every 8–20s; success and error variants; a heart or dizziness after a drag) — the same gesture all day got old. Props are shared by every pet, so a new pet gets them for free.

## Open questions

- The window background follows the main pane's agent, not the focused one. Change it?
- Do layouts persist between launches? (not today)
- The main pane cannot be closed; only the extra panes can.
