# Design system: Facet

How to build a screen that belongs in Facet. Start at [New screen](#new-screen) and use the rest as reference. The values live in [`tokens.css`](web/src/styles/tokens.css): if this file and the code disagree, the code wins until the owner decides. Why each rule exists is in [docs/DESIGN-LOG.md](docs/DESIGN-LOG.md); who it is for is in [PRODUCT.md](PRODUCT.md).

## Overview

**A quiet workbench for loud agents.** Neutral greys, one size of text for almost everything, thin lines. The only things with colour or character are the agents: each one's accent and its pixel pet. A new screen should look as if it had always been there.

- **Calm:** solid mid greys, one 1 px line, no shadow, no glass, no gradient, no glow.
- **Dense, not cramped:** 28 px controls, 13 px text, spacing on a 4 px step.
- **Aligned:** everything in a column shares one left and one right edge.
- **Honest:** never show invented data. No data is an empty state or "—".
- **Still:** motion answers the user or marks work in progress. Nothing enters on its own.

It must never read as a raw terminal (mono everywhere), a generic chat app, or a generated landing page (greeting, badges, stat cards, copy that repeats its title).

## Colors

Dark only. Four greys, each a step lighter, the same for every agent and with none of its colour in them.

| Token | Value | Use |
| --- | --- | --- |
| `--shell` | `#141416` | The window around everything: title bar, rail |
| `--side` | `#1B1B1D` | A step back: list, tab row, code blocks |
| `--bg` | `#222224` | The sheet, where the content is |
| `--surface` | `#2C2C2F` | What lies on the sheet: message box, menus, cards, dialogs |
| `--text` | `#F1F2F4` | Text, and the fill of a primary button |
| `--muted` | text at 62% | Secondary text, icons at rest |
| `--line` | text at 11% | Every border and divider, tracks of bars |
| `--fill` | text at 8% | Hover, the row picked, fields, inline code |
| `--accent` | per agent | See below |
| `--ok` | `#7FD6A4` | What was added or went well, strings in code |
| `--danger` | `#FF6B74` | What failed, was removed or cannot be undone |

Accents are the companies' own colours: Claude `#D97757`, Codex `#B1A7FF`, Gemini `#3186FF` (from their logos), Grok `#F1F2F4` (its brand is black and white), Cursor `#F54E00` (cursor.com), OpenCode `#DCDE8D` (its `oc-2` theme). Put `data-agent="codex"` on an element and everything inside takes that agent's.

- **The accent rule.** Accent means *this agent*, *focus*, *on*, or *it needs you*. Used on: the logo of the agent picked, Send, focus rings, links, switches and ticks, progress, the dot of a chat that waits, keywords in code. Never on: headings, list marks, decoration, whole backgrounds, the user's bubble.
- **The brown rule.** Never mix an accent into a grey ground: orange in dark grey is brown.
- **Exempt:** the pets' artwork, the bots' faces and what programs print in the terminal.
- **No new colours.** A new status is told by shape, icon or word first (the rings in `StatusIcon.tsx`). The one exception is Ultracode's violet, inside its own control.
- **Contrast.** `--muted` passes 4.5:1 on all four greys. Text at 50% is only for metadata on `--side`. The accents of Claude (4.46:1), Gemini and Cursor (4:1) fall short of 4.5:1 on `--surface`: there, use them on icons and bars, not on small text that has to be read.

## Typography

Geist for everything; Geist Mono for code, paths, branches, commands and counts beside them. Both self-hosted and subset: a new letter, weight or OpenType feature needs `scripts/subset-fonts.py`.

| Role | Size/line | Tokens | Where |
| --- | --- | --- | --- |
| Metadata | 11/16 | `--t-sm` `--l-sm` | Times, counts, hints, buttons, chips |
| List | 12/18 | `--t-ui` `--l-md` | Sidebar, tabs, title bar |
| **Everything** | 13/18 | `--t-md` `--l-md` | The default, set on `body` |
| Reading | 14/24 | `--t-read` `--l-read` | Replies, and the message box at 14/22; nothing else |
| Title | 15/22, 600 | `--t-lg` `--l-lg` | The title of a page or dialog, one per screen |
| Reply title | 17/24, 600 | `--t-xl` `--l-xl` | `h1` and `h2` inside a reply |

- Weights: 400 for text, 500 for controls and names, 600 for titles. Never bolder, never lighter.
- Rank by weight and by `--text` against `--muted` before reaching for another size. No other sizes.
- Numbers that change or line up take `font-variant-numeric: tabular-nums`.
- One line that may not fit ends in an ellipsis: `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap`.
- Sentence case. No all caps, no eyebrow over a title, no gradient text.

## Layout

```text
┌ title bar (36, --shell) ── project › branch › chat ─────────── window ┐
│rail│ list (248, --side) │ tabs (36, --side)                           │
│ 48 │ head               ├─────────────────────────────────────────────┤
│    │ rows, 28           │ the sheet (--bg)                            │
│    │                    │        column of 660, centred               │
│    │ foot: plans        │        message box, status line             │
└────┴────────────────────┴─────────────────────────────────────────────┘
```

Outside in: project, then chat, then what the chat touches. Put a new thing where its scope is:

| It belongs to | It goes in | Example |
| --- | --- | --- |
| The whole app | A page in Settings, or an action in Ctrl+K | Accounts |
| A project | The rail, or the branch it works on in the list | Its chats |
| No project | A section at the foot of the list | Bots, teams |
| One chat | A tab over the sheet (`ViewTabs`) or a side panel (`.dock`) | Changes, Terminal |
| The next message | The bar of the message box, as a chip with a menu | Model, permission mode |
| One message or tool | In the thread, on the 660 column | Permission card |

A screen of its own is the last resort: bots tried a page and a form three times and ended as a contact, a bar and a panel.

- **Spacing:** `--s-1` 4, `--s-2` 8, `--s-3` 12, `--s-4` 16, `--s-5` 24. Inside a control 4 to 8, between related things 8, padding of a card 12, padding of a page 24, between groups 24.
- **Heights:** controls and rows `--ctl` 28, small ones 24, bars `--bar` 36, settings rows 44 at least. Nothing clickable under 24.
- **Widths:** the chat's column `--col` 660, Settings 860, side panel 400 (dragged from 280 up, never over 45% of its pane), dialog 520, palette 600, menus 168 to 380.
- **Edges:** text, icons and dots line up on the column's edges, not their boxes. A bare icon button at the end of a row takes a negative margin so its strokes meet the edge.
- **Lines meet:** a header beside another has the same height, so their bottom lines are one line.
- **No jumps:** what loads late or changes state keeps its room from the start (`min-height`, a fixed width for a number).

**A pane is not the window.** With the split a screen may be 380 px wide in a 1900 px window, so lay out with container queries, never `@media (max-width)`. Steps in use: `main` 720 (tighter padding, the box goes to the bottom), `main` 560 (replies at 22 px lines), `pane` 560 and 380 (its header drops the branch, then the project), a panel's container 620 (it floats over the chat), `settings` 620 (sections become chips), `composer` 660, 420 and 380 (tighter, then labels fold into icons). Short of room, drop the least useful first; the title is cut last.

## Elevation & depth

No shadows. A thing is higher because it is a step lighter and has a `1px solid var(--line)`. In code that is the class `glass` (`--surface`, line, radius 12): the name is a leftover, the surface is solid.

- One level of box. Never a card inside a card: inside, separate with a line or with space.
- What covers the app (palette, a new dialog) dims it with `--shell` at 55%.
- Layers: 1 to 7 inside a pane, 29 and 30 update banner and toast, 40 menus, 50 tooltips and what is being dragged, 60 image viewer. A `<dialog>` is in the top layer and needs none.

## Shapes

| Radius | Where |
| --- | --- |
| 4 `--s-1` | Small things inside a control: segment, checkbox, `kbd` |
| 8 `--s-2` | Controls and rows: button, field, chip, menu row |
| 12 `--s-3` | Containers: menu, card, code block, dialog, toast |
| 14 `--r-sheet` | The sheet and the palette |
| 16 | The message box, the user's bubble, a board's lane |
| Round | Send, switches, dots, avatars |

What sits inside a rounded box has a smaller radius than the box. Icons are Lucide at 16 px with a 1.6 stroke, 12 for chevrons, always through `<Icon id="i-…">` (add the new one to the map in `Icon.tsx`). Agents' logos are `g-…` in the sprite of `web/index.html`.

## Components

Reuse before writing: most screens need no new CSS.

| Need | Use |
| --- | --- |
| Action | `.btn`; `.btn.primary` for the one that matters, `.btn.link` for the quiet one, `.btn.danger`, `.btn.sm` |
| Icon action | `.icon-btn` with `aria-label` and `data-tip` |
| Row in a list | `.nav-row`; `.conv` for a chat; `.ws-row` for a file |
| Section that folds | `<Fold>` |
| Choice, 2 to 6, in sight | `<Seg>` |
| Choice in a form | `<Select>` (`settings/Controls.tsx`) |
| On or off, kept | `<PrefSwitch>` |
| Chip that opens a menu | `<Pop>` with a `.model-chip` as trigger |
| Menu of actions | Base UI `Menu` or `ContextMenu` with `.menu.glass` and `.menu-item`, inside a `Positioner className="bu-pos"` (without it the menu lands in the wrong place) |
| Question that stops the user | `<dialog>` with `showModal()`, as in `TrustDialog.tsx` |
| Question from an agent | `PermCard` in `thread/Blocks.tsx`, in the thread, not a dialog |
| Side panel | `.dock` (it resizes and floats in a narrow pane by itself) |
| Settings page | `.s-label`, `.s-card`, `.s-row`, `.s-name`, `.s-value` |
| Bar of use | `.upop-bar`; a ring in `Rings.tsx` |
| Said once, then gone | `toast()` from `state/ui.ts` |
| Name of an icon, extra detail | `data-tip="…"`; there is one tooltip for the whole window |

- **Button.** 28 px, 11/500, line border, no fill; hover `--fill` (a primary dims instead). One primary per view, light on dark (`--text`); only Send takes the accent.
- **Row.** 28 px, 8 px sides, radius 8: icon, name that gives way, metadata at the right edge. Hover and picked are `--fill`. Its actions show on hover and on focus, in the place of the metadata.
- **Field.** 28 px, `--fill`, line border, radius 8. Focus turns the border to `--accent`, with no ring. Label above in 11/500 `--muted`, 8 px between them. Some older fields have another ground; do not copy them.
- **Menu.** `.glass`, 8 px padding, rows of 28. The tick of the one picked is on the right, in the accent. A choice may say what it is for in one 11 px line under its name. It scrolls inside, and what must stay in sight sits at its foot.
- **Dialog.** Up to 520 wide, 24 px padding, title 15/600, body 13, buttons at the bottom right, primary last. Esc is always the safe answer.
- **Panel.** Header with the title (13/500 or 600) and the close button at the right edge. Groups 24 apart, 8 inside one. Edits are kept as they are typed: no Save.
- **Settings row.** Name on the left, control on the right, 44 px, lines between rows. A name that needs explaining needs another name.
- **Card in the thread.** On the 660 column, `--surface` and a line, no accent. Rows of one line, with how it stands as a word on the right ("Done · 12s"); the rest goes in the tooltip. Things of a kind that come together are one list, not a card each.
- **Question** (`PermCard`). What it wants to do, the change or the command, then the answers one a line: number, words, key. The first is lit and is what Enter gives; arrows and numbers work too. Never a row of coloured buttons. Answered, it leaves a line only if nothing else tells what happened.
- **Change** (`DiffBody`). Edge to edge in its card, line numbers, the code's own colours; added and removed are told by ground and sign. Never a box inside the box, and never behind a click when it is up for approval.

### States

Every new piece has all of these before it is done:

| State | How |
| --- | --- |
| Hover | `--fill`, or `--muted` to `--text`; only inside `@media (hover: hover)` |
| Focus | `2px solid var(--accent)`, offset 2; `-2px` where the parent clips |
| Pressed | `scale: .96` on buttons (add the class to the list in `style.css`); none on rows and tabs |
| Picked | `--fill` and `--text`, with `aria-pressed`, `aria-selected`, `aria-checked` or `aria-current` |
| Off | `aria-disabled` and 40 to 50% opacity, with a `data-tip` that says why |
| Working | The accent dot, breathing; or the control's own words ("Importing…"). No skeletons, no bar with no real progress |
| Empty | One muted line that says what is missing, and the action if there is one |
| Failed | Something on screen: `--danger` in its place, with what happened and how to go on, until solved. An action that did not work: a `toast()` with the cause |
| Needs you | A dot with a ring, in the accent, wherever the thing is listed |

### Motion

One curve, `--ease`, with no overshoot. `--t-fast` 120 ms for colour and small moves, `--t-menu-in` 160 ms and `--t-menu-out` 100 ms for what opens and closes: out is faster than in. `--t-theme` 200 ms when the agent, and so the colours, change.

- What comes from the keyboard shows up at once: palette, find bar, sidebar.
- The more often it is seen, the less it moves.
- Animate `opacity`, `scale` and `translate`. Never width, height or position in the layout.
- A menu grows from the control that opened it, from `.96`, never from 0.
- With `prefers-reduced-motion`, movement goes and fades stay.
- Showpieces exist and are taken: pets, the aurora over a new chat, bots' faces, a board's pixels, Ultracode. Another one is the owner's call.

### Words

- English first, Brazilian Portuguese beside it, both in `web/src/lib/i18n.ts`: `m("…")` for fixed text, `t.group.key` when it takes values. Dates and numbers follow `LOCALE_TAG`.
- A button is a verb and says what happens ("Create pull request", not "OK"). The same thing has the same name everywhere.
- No helper text, taglines or subtitles. If a control needs explaining: rename it, move it, or hide it while it cannot work. Data, errors and confirmations are not helper text.

## New screen

1. **Place it.** Find its scope in the table under Layout. Settle what the user comes to do there, and make that the one thing that stands out.
2. **Build it from the table under Components**, with a real chat, project or file. Start with no new CSS.
3. **Add only what is missing.** One-off layout in `tw:` utilities; anything with states, or that overrides an existing class, in the stylesheet of its area in `web/src/styles/` (those sit outside Tailwind's layers and win). Only tokens: no loose colour, size or gap. A token with no utility is written `tw:bg-(--side)`, `tw:h-(--ctl)`, `tw:text-(length:--t-ui)`.
4. **Go through the states table**, with long names, zero items, a hundred items and no connection.
5. **Do it by keyboard only.** Everything is reached, focus is always in sight, Esc closes, and a control that goes away hands the focus on with `focusIfLost`. A field that sends on Enter asks `composing()` (`lib/format.ts`) first, or it sends in the middle of a Japanese word. If it is worth a shortcut, it is worth a line in the palette.
6. **See it in the real app**: alone, in a 380 px pane, in Portuguese, with Claude and with Grok (whose accent is white), and with reduced motion.

A group of settings, whole:

```tsx
<>
  <h4 className="s-label">{m("Claude in Code mode")}</h4>
  <div className="s-card">
    <div className="s-row">
      <span className="s-name">{m("Name")}</span>
      <PrefSwitch pref="key" label={m("Name")} />
    </div>
  </div>
</>
```

The webview sets limits: WebKitGTK on Linux (an effect that works in Chrome may not work there), and a CSP with no inline `<style>`, script or `setAttribute("style")`; React's `style` prop is fine. No `:has()` that can match in the chat, the list or what holds them: Chromium (Windows) then restyles everything on each streamed frame. Set a class from React.

## Do's and don'ts

**Do**

- Do take the nearest screen that exists and match its edges, heights and words.
- Do say it with a line and space before a box, and with weight before size.
- Do keep each agent recognisable: its logo, its accent, its pet.
- Do cut one more thing before calling it done.

**Don't**

- Don't use shadows, blur, glows, decorative gradients, or a colour that is not a token. (The fade at the thread's edges is not decoration: it says there is more.)
- Don't put cards in cards, or give every group a box.
- Don't greet, congratulate, badge, or show a figure nobody asked for.
- Don't build a second way to do what a menu, a tab or Ctrl+K already does.
- Don't tint grounds with the agent's colour.
- Don't invent data to fill a screen, not even in a mock inside the app.

## Landing

`apps/site` has the same colours, Geist and pets, with room the app does not have: large type, an agent's colour over a whole section, springs on what is thrown. Each section is one feature to play with, on one column, with one gap and one title style (`apps/site/src/lib/layout.ts`). What is only an example says so, and the only figures are the ones measured in the README.
