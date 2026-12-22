# DESIGN.md · Facet

> If this file and the code disagree, the code wins until the person decides. Note the conflict under Open questions.

## Product

Desktop client (Tauri: Linux, Windows, macOS best effort) that replaces the Claude desktop app for daily use. One window to chat with Claude, Codex, Gemini, Grok, Cursor and OpenCode through their official CLIs, each on its owner's paid plan. Used at a desk, in long sessions, often next to an editor.

Main job of the most-used screen: talk to an agent and read its answer, in Chat (lean, cheap context) or Código (agent works in a project folder and asks before running tools).

Next feature: **split view**, several conversations visible on the same screen, so Facet becomes a drop-in replacement for running several agent sessions side by side in a tiled terminal.

## Audience and voice

Developers who already use agent CLIs (the owner and friends). Comfortable with branches, worktrees, tokens and plan limits. UI is English by default, Brazilian Portuguese in Settings; short, plain labels, no marketing tone. No taglines, helper text or secondary labels: when a control needs explaining, rename it, regroup it or hide it while it can't work. Data, errors, confirmations and the folder trust question are not helper text. Dates and numbers follow `LOCALE_TAG` (`web/src/lib/i18n.ts`).

## Mood

Words: glass, prismatic, calm (assumed: taken from obsidian-prism, not said in these words). Never like: "feio, longe do prism" (the egui version); a raw terminal (monospace everywhere, flat colours); a generic chat app.

## Brand

- Look: a quiet, modern dev tool. Solid surfaces, one border for elevation, no glass, no glowing rims, no gradient text. Left obsidian-prism in Dec 2026.
- Logo: "CD" mark (`icons/`).
- Colour: dark only. Three neutral darks (`--shell` around, `--bg` for the sheet, `--surface` for what lies on it), the same for every agent and with none of its colour in them. One `--accent` per agent, the company's own: Claude `#D97757`, Codex `#B1A7FF`, Gemini `#3186FF`, Grok white, Cursor `#F54E00`, OpenCode `#DCDE8D`. It marks the agent picked, Send, focus, links and keywords in code. `--sky` lists the brand's colours for the aurora over a new chat, and nothing else. `--ok` is what was added and strings in code; `--danger` what failed or went. `--muted`, `--line` and `--fill` are `--text` at 62, 9 and 7%. Exempt: the pets' artwork, the bots' faces and what programs print in the terminal.
- Layout: the window is a dark frame (title bar and sidebar, no lines between them) and the content is a rounded sheet inside it. In a split each pane is a sheet of its own. The sidebar steps back: 13 px, dimmed, only the open chat and the ones waiting stand out.
- Spacing: 4, 8, 12, 16, 24 (`--s-1` to `--s-5`), also the radii (4 small, 8 controls, 12 containers). Controls are 24 or 32 px tall. Surfaces are solid with a 1 px `--line`; no shadows.
- Type: Geist, 12/16 metadata, 13 the sidebar, 14/20 everything, 15/26 replies, 16/24 headings and page titles, 20/28 the titles inside a reply. Geist Mono for code and numbers. Self-hosted in `web/public/fonts/`; the site loads the same faces.
- Motion: one exponential ease-out (`--ease`), no overshoot. Motion only answers the user (menus, tooltips, toggles) or marks work in progress (spinner glyph, sidebar dot): no entrances, no press shrink.
- Character: one pixel-art mascot per agent (`web/src/lib/mascot.ts`). The glyph field background is gone.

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
- 2026-12-10 — Landing page (`apps/site`, Next.js + Motion + better-intl) reuses the app's own glyph field and pets (`web/src/lib/glyphs.ts`, `mascot.ts`) and copies the agent colour tokens — the site must look like the app, not like a template.
- 2026-12-10 — The landing's hero window is an HTML mock with no usage numbers or chats, and its agent cycle re-tints the whole page — a mock must not invent data, and the per-agent tint is the product's signature.
- 2026-12-10 — Landing entrances (karaoke title, rises) are CSS gated on a `.js` class, so the page reads fine before hydration and without scripts; reduced motion flattens the window tilt, stops the agent cycle and Lenis.
- 2026-12-10 — Landing numbers are only the README's measured ones (−60%, −42%, ~1,900 vs ~61,500 tokens); downloads come from the latest GitHub release, with a link to the release page when GitHub can't be reached.
- 2026-12-10 — Landing marks Gemini, Grok, Cursor and OpenCode as beta — they run in Facet but aren't tested end to end yet.
- 2026-12-10 — Landing feature cards use interactive HTML demos instead of screenshots (context bar with the measured ~61,500 vs ~1,900 tokens, a permission card that folds into its receipt, Claude's model and effort picker up to Ultracode, focusable split panes) — screenshots went blurry when cropped and showed old data.
- 2026-12-10 — Landing polish: titles rise word by word, cards light up under the pointer (one page-wide listener sets --rim-x/--rim-y, the app composer's own rim light), agent tiles tilt and their pet hops on hover, packets run along the how-it-works wires once drawn, savings show terminal-vs-Facet bars from the measured amounts, and the footer ends on a giant rim-gradient "Facet" — motion that explains the product (live processes, per-agent colour, smaller context), not decoration. All of it stops under reduced motion.
- 2026-12-10 — The landing's window mock uses the app's own agent logos (sprite copied from `web/index.html`) and icon-only Chat/Code buttons — the mock must match the app as it ships today.
- 2026-12-10 — The footer drops the small logo and ends with the six pets flying in on jetpacks, landing on a line of light and dancing over the giant "Facet" — one wordmark, and a closing beat that only this product can have.
- 2026-12-10 — Agents section is a mixed-size bento (Claude big, Codex and OpenCode wide, Grok tall, Gemini and Cursor small), each tile lit by its own rim colours with the app's logo and a large pet — the owner picked it over a list+panel and a scroll strip; the two agents tested end to end get the biggest tiles.
- 2026-12-10 — Download is the page's ending: one tilted glass card floating over the giant "Facet", with the visitor's system as the big button, every other file behind "Other systems and files", and the pets landing on the card's top edge — the owner picked it over a single centred button and a list of rows.
- 2026-12-10 — Landing nav is a floating glass capsule with a sliding pill under the section on screen and the reading progress on its bottom edge — the full-width bar read as a template. Agent tiles now carry real facts (how each CLI runs and how you sign in, from the README) and the pet sits on a small rim-lit composer, with the agent's logo as a faint watermark — the tiles were mostly empty.
- 2026-12-10 — Magnetic buttons pull at most 5px and measure from their resting box — the first version fed its own offset and pushed the hero's Download over "View source".
- 2026-12-10 — Landing: every clickable element shows the pointer cursor (Tailwind 4 resets buttons to the default one); the download card's file list is one row per system with each file as a chip, and the card straightens while the list is open.
- 2026-12-10 — The hero has no release chip: the owner didn't want it; the version still shows on the download card.

- 2026-12-14 — Redesign away from obsidian-prism, app and site together: Geist instead of Inter and Instrument Serif, solid surfaces instead of glass, border instead of the prism rim, no glyph field, no aura or grain on the site, no gradient text, no overshoot easing, no section kickers. Pets and per-agent colour stay — the owner found the prism look dated and wanted something more modern; those two are what only Facet has.
- 2026-12-15 — New chat centres the composer (bottom in panes under 720px) and puts agent and mode above the text, the rest below: who, what, how. Diffs mark an addition with a fill and a removal in red, since green is not a token.
- 2026-12-15 — Decoration cut from the app: greeting, home cards (heatmap and quota), page glow, entrance animations, Ultracode's purple effects, the joke spinner verbs, badges and capsules, and copy that repeats its title — the owner asked for the generated-looking parts to go. Plan usage stays in the composer ring and in Settings; pets and per-agent colour stay.
- 2026-12-15 — Effort lives at the top of the model menu and plan usage is a bare ring (numbers on click) — both were one more thing to read in a bar that is on screen all the time; the context ring keeps its percentage, or the two rings would look the same.
- 2026-12-15 — The empty chat lists up to four chats to pick up, the ones waiting for the user first, and the folder's uncommitted files in Code mode — the screen was too empty, and this is the user's own data, not a greeting, prompt ideas or a chart.
- 2026-12-15 — Landing cut to what informs: headline, download, one real screenshot, the agents table, four features, the measured savings and the FAQ. Gone: the window mock, agent cycling, tilted screens, live feed, wires diagram, scroll-lit statement, interactive demos, count-ups, entrances, smooth scroll, floating nav and giant wordmark, with Motion, Lenis and Lucide — the owner asked for the generated-looking parts to go. Pets stay, one per row of the agents table. Replaces the landing entries above.
- 2026-12-15 — Landing rebuilt around one idea: the page behaves like Facet's window. The hero is the app with four agents at work, laid back in perspective and usable after a click; below it each section belongs to an agent, whose pet stands on the section's rule. The page keeps one colour: tinting it per section and on hover was tried and dropped, the owner found the constant change annoying, so an agent's colour stays on its pet, logo, pane and accents. The header is only the logo and Download; GitHub and the language are in the footer. Nothing sits in a card: figures go straight on the page, split by hairlines, titles in two tones. References: Linear and our own oss-board. The plain version before it was clean but could have been anyone's. The footer wordmark with the pets stays.
- 2026-12-15 — The landing's window shows sample chats, but still no model, usage or price; the only figures on the page are the README's measured ones.
- 2026-12-15 — Landing motion answers the visitor or explains the product: the hero's entrance, the window swinging flat, the pets. Keys act with no animation, and there are no scroll reveals or count-ups. Reduced motion drops movement but keeps fades, and nothing loops out of sight.
- 2026-12-16 — Landing tells one story: the window, a chat passed from Claude to Codex, the six agents, what Claude reads, the questions. The code mode and effort sections are gone — they repeated the window's demo. Titles are one plain line in one tone; two-tone slogans read as generated. The footer keeps its own.
- 2026-12-16 — The handoff is a real recording of the app, cut and sped up, and the page says so — another mock would prove nothing. It grows a little with the scroll, the page's one movement tied to it besides the token tower.
- 2026-12-16 — The agents are six strips in their own colours, replacing the table: the one pointed at opens on a single spring, and the keyboard opens it at once. The colour stays inside the strip, so the page keeps its own.
- 2026-12-16 — The savings are a tower of 615 squares (100 tokens each) flattening Claude's pet; scrolling takes off what Facet leaves out, down to 19 — the owner's idea, and both figures are the README's measured ones.
- 2026-12-16 — The hero's window can be thrown by its title bar and springs back, the pets on its edge open panes, and presses give under the pointer. Springs overshoot only when something was thrown or carries weight. This is the site's rule; the app still has no overshoot and no press shrink.
- 2026-12-16 — The landing's header is translucent and the content blurs under it, fading out with no line; solid under reduced transparency or more contrast. The only glass on the page.
- 2026-12-16 — Every landing section shares one column, one distance from the one above and one opening (`apps/site/src/lib/layout.ts`, `Opening` in `Section.tsx`): title on the left, text on the right.
- 2026-12-16 — In Code mode the composer's folder chip shows the branch checked out, read from git, and the title bar keeps only the folder — the owner is used to seeing it in Claude Code's terminal, next to where you type, and once is enough. Short of room, the branch is cut before the folder's name.
- 2026-12-21 — A bot's face is cut from Facet's own mark: a rounded shape in facets that meet at one point, two eyes on the largest one, the mark's greys and the agents' accents. Six shapes, each with its own cut and face colour. Anime characters in pixel art were tried and dropped: they belonged to no part of the product. Pets stay the agents'.
- 2026-12-21 — The face opens into 2.5D (facets apart, at different heights) while the pointer or the keyboard is on its row, or while it runs; it follows the pointer, and turns around on a click, on a new shape and when a run ends — the owner asked for charm here, and it still only answers the user or marks work. At rest it is a still picture; reduced motion opens it with no turn, wave or blink.
- 2026-12-21 — A bot is a contact, as in Grok Bot (the owner's reference): in the sidebar its face, name, time and last words; over its chat one bar with who it is; behind the name, a panel with everything about it, kept as it is typed. No screen of its own and no Save: three versions with a page or a form for making one were rejected.
- 2026-12-21 — Making a bot is sending its first message in the ordinary box, with the bot itself over it, 128 px, in the pet's stead: its facets drift apart, asleep, and come together when the text says what to do. Under it, only what was understood: its name and when it runs (`lib/when.ts`). Sending, it flies to the chat's bar, turning. No name field, no schedule control, no Create: each was tried and dropped (the owner), and so was the version with no figure, which was missed.
- 2026-12-21 — Unlike Grok Bot, each run is a chat of its own and the panel lists them: one endless chat would send all of its past on every run.
- 2026-12-21 — The bots' faces move on springs (`lib/spring.ts`): critically damped, except the turn after a click and the facets falling into place, which overshoot. Large ones rest at an angle, or the depth would not show; their sides are lit by where they face. The only loops are the drift while asleep and the wave while running; reduced motion has neither. In a bot's chat the agent's pet steps aside: one character on screen.
- 2026-12-22 — A team's board follows the owner's oss-board: lanes over a relief in dots (one per team, drawn once, no loop), compact cards, and one panel floating on the right. It replaces the fixed chat column and the row of pets. Status is told by the shape of a ring, in the lead's accent: no new colours.
- 2026-12-22 — Going between the chat and a board is the app's one big move: the message box breaks into pixels in the team's colours and they build the lanes, about 0.7 s, and back. An exception to "no entrances", asked by the owner. Never from the keyboard, never with reduced motion, and the board takes clicks meanwhile.
- 2026-12-22 — Visual refresh: sheet inside a dark frame, a faint tint of the pet instead of a ground per agent, larger reading text, 18 px message box and bubble. The owner found the app raw and turned down three louder directions (cut planes after the logo, a shell flooded with the agent's colour, a pixel title font): modern and clean, close to their oss-board and to Linear's calmer 2026 sidebar.
- 2026-12-22 — New pets: a mouse for Cursor (the pointer) and a rubber duck for OpenCode (the one code is explained to), in place of the two boxes, which read as furniture; Grok's cat redrawn: grey fur lit from above instead of a white outline, big eyes with pupils, white muzzle and paws, a thick tail. Hats sit on the head, between the ears.
- 2026-12-22 — The darks lost the pet's tint and the accents are the companies' own colours — orange in a dark grey is brown, and the owner found the colours dull and asked for the ones the companies use. Sources: Codex and Gemini from their logos' gradients, Cursor from cursor.com's stylesheet, OpenCode from its `oc-2` theme (its logo has no colour), Grok black and white. Cursor's mouse went from violet to orange with it.
- 2026-12-22 — An aurora in dithered pixels over a new chat, in the brand's colours: the one showpiece, in the pets' own pixels, in room that was empty. Drawn once; it moves only when another agent is picked, its pixels turning into the new one's. Once the chat starts, a 64 px strip of it stays over the thread, where no text runs, and the bubble, list marks, code and permission card take the accent: without them the chat looked like another app (the owner).
- 2026-12-22 — In the agent switch only the one picked says its name; the others are logos with a tooltip. Additions in a diff are green now that `--ok` is a token.
- 2026-12-22 — The landing was redone below its title, picked by the owner over a split-screen page and a page that was a chat: the hero opens under the aurora, here in all six companies' colours, and the footer stays. In between, each section is something to play with that is also the feature: drag a chat to another agent, approve a team's board, 61,500 dots that are one token each, a bot's sentence that moves the sky to its hour (read by the app's own `when.ts`), and the questions asked to the rubber duck. It replaces the leaning window, the handoff recording, the agent strips and the token tower.
- 2026-12-22 — On the landing, colour may fill a whole section: whoever holds the chat paints it with its company's second colour, so the pet stands out from its ground. The app keeps its neutral darks. What is only an example says so on the page.

## Open questions

- The window background follows the main pane's agent, not the focused one. Change it?
- Do layouts persist between launches? (not today)
- The main pane cannot be closed; only the extra panes can.
- Landing: deploy target and domain (Vercel project not created yet).
