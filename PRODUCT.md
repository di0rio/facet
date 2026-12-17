# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Tauri 2 desktop app; the interface is a WebKitGTK/WebView2 webview, so web rules apply.)

## Users

Developers who already use agent CLIs (the owner and developer friends), at a desk, in long sessions, often next to an editor. Comfortable with branches, worktrees, tokens and plan limits.

## Product Purpose

One desktop window to chat with Claude, Codex, Gemini, Grok, Cursor and OpenCode, each on the user's own paid plan, instead of one app or terminal per agent. The chat is the focus; plan usage is secondary. Success: the user stops opening the Claude desktop app and tiled terminals.

## Positioning

Several agents side by side in one window, each running its official CLI (never the API with the plan's token), each recognisable by its own colour and pixel pet.

## Operating Context

- Chat mode: lean context, no project files. Código mode: the agent works in a folder or a git worktree and asks before running tools.
- Split view: up to 4 panes, each a conversation with its own agent.
- Team (in progress, Dec 2026): a lead agent splits a goal into tasks for other agents, the user approves, the tasks run in parallel, the lead reviews. Inspired by Paperclip (paperclip.ing), without its server, org chart, heartbeats or USD budgets.

## Capabilities and Constraints

- Agents run as child processes of the official CLIs (`claude -p` stream-json; the rest over ACP). Claude.ai Projects, Artifacts, connectors, cloud memory and voice are out.
- History in SQLite, written by the Rust side.
- Never show invented data: no data means an empty state or "—".
- The user's preferences (model, effort, auto-summary) are never changed by Facet.
- Token-cost changes ship only if `scripts/bench-tokens.sh` shows a drop.
- Team, from the owner (2026-12-17): the plan must be editable before it runs; a team must be reusable (saved members and roles); the user must be able to give an instruction to one specific member; members must be visible as themselves (their pets); a team is global, not tied to one project.

## Brand Commitments

- Name: Facet. MIT licence.
- Per-agent colour and one pixel-art pet per agent are the product's signature (see DESIGN.md).
- UI in English by default, Brazilian Portuguese in Settings; short, plain labels, no marketing tone, no helper text.

## Evidence on Hand

- Measured token savings in the README (−60%, −42%, ~1,900 vs ~61,500 tokens). No customers, prices or benchmarks beyond those.

## Product Principles

- The chat comes first; everything else stays out of its way.
- Each agent stays recognisable at a glance.
- Nothing runs or spends the user's plan without the user asking for it.
- Smallest correct solution; no feature before the phase that needs it.
