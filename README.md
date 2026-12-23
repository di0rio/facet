<div align="center">

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/logo/final/facet-horizontal-on-light.svg">
  <img src="docs/logo/final/facet-horizontal.svg" alt="Facet" width="280">
</picture>

**Claude, Codex, Gemini, Grok, Cursor and OpenCode in one window, on your own plans.**

Rust and Tauri · the official CLIs, never the model APIs · fewer tokens than the terminal · up to 4 chats side by side · teams and bots

[Website](https://facet.di0rio.dev) · [Download](https://github.com/di0rio/facet/releases/latest) · [A quick tour](#a-quick-tour) · [How it works](#how-it-works) · [How much it saves](#how-much-it-saves)

**English** · [Português (Brasil)](README.pt-BR.md)

<br>

<img src=".github/assets/facet-agents.webp" alt="A recording of Facet: the new chat screen changes color and pet with each agent, the effort bars turn violet on Ultracode, Claude plans a change, carries it out and shows the diff before each edit, and Ctrl+K opens three more chats side by side" width="100%">

</div>

<br>

A desktop client in Rust (Tauri) to chat with Claude, Codex, Gemini, Grok, Cursor and OpenCode in one window, as a replacement for the Claude desktop app. Each agent wears its own company's colors, over an aurora drawn in the same pixels as its pet.

Personal, open-source project (MIT, see [LICENSE](LICENSE)). Facet is not affiliated with Anthropic, OpenAI, Google, xAI, Anysphere or the OpenCode team. Everyone uses their own accounts and follows each service's terms.

## A quick tour

<img src=".github/assets/facet-team.webp" alt="A recording of a team: Claude splits a launch into three tasks, Codex, Cursor and Grok run them on a board, and Claude reviews the result" width="100%">

**Teams.** Claude plans, you approve, Codex, Cursor and Grok get to work, and Claude reviews what came back.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/chat.webp" alt="A chat with Claude: a TypeScript function and two bullets"></td>
<td width="50%"><img src="docs/screenshots/code.webp" alt="A permission card with the diff of the edit Claude wants to make"></td>
</tr>
<tr>
<td><b>Chat that costs little.</b> This whole exchange used about 1.3K tokens: the total stays under the message box.</td>
<td><b>You have the last word.</b> With "always ask", Code mode shows the diff before it touches the file.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/split.webp" alt="Four chats side by side, with Claude, Codex, Cursor and Grok"></td>
<td width="50%"><img src="docs/screenshots/bot.webp" alt="A new bot, put together from one sentence"></td>
</tr>
<tr>
<td><b>Four agents, one window.</b> Each pane keeps its own agent, model and pet.</td>
<td><b>A bot is one sentence.</b> Say what it does and when; Facet reads the schedule from the text.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/models.webp" alt="Claude's model menu, with the effort bars at its foot, on Ultracode"></td>
<td width="50%"><img src="docs/screenshots/settings.webp" alt="Settings: the agents, their default models and accounts"></td>
</tr>
<tr>
<td><b>Real model names.</b> Read from Claude Code's local catalog, no tokens spent. The effort bars under them go up to Ultracode.</td>
<td><b>Settings.</b> Which CLIs are missing and how to install them, several accounts per agent, and the language.</td>
</tr>
</table>

<sub>Real recordings and screenshots of Facet 0.24, with real answers; the team's recording is from 0.23. The recordings are cut and sped up.</sub>

## How it works

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/facet-how-it-works-light.png">
  <img src=".github/assets/facet-how-it-works-dark.png" alt="Facet runs each official CLI as a child process: claude -p over stream-json, and codex-acp, agy acp, grok agent stdio, cursor-agent acp and opencode acp over ACP. Each CLI signs in with its own command. Facet never calls the model APIs and never reads your auth tokens." width="100%">
</picture>

Facet never calls the model APIs. It runs each vendor's official CLI as a child process and talks to it over ACP (Agent Client Protocol), or over `claude`'s headless stream-json. Each agent uses its owner's own paid plan, the way each vendor's terms allow. The reasoning is in [docs/PLANO.md](docs/PLANO.md) (Portuguese).

## Agents

| Agent | How Facet runs it | Sign-in |
|---|---|---|
| Claude | `claude -p` (stream-json) | `claude`, then `/login` |
| Codex | `codex-acp` | `codex login` |
| Gemini | `agy acp` (Antigravity CLI) | `agy acp --login` |
| Grok | `grok agent stdio` | `grok login` |
| Cursor | `cursor-agent acp` | `cursor-agent login` |
| OpenCode | `opencode acp` | `opencode auth login` (optional: it has free models) |

Settings shows which CLIs are installed and signed in, with the install command for the missing ones.

## What it does

- **Chat** with lean defaults: in Chat mode the agents run without your MCP servers, plugins and project files, so each turn costs a fraction of the tokens.
- **Projects**: a rail on the left holds a tile per folder you work in, with the project's own icon. Pick one and the list shows its chats, hung from the git branch each one works on; the first tile shows every chat.
- **Code mode**: the agent works in a folder you pick, optionally in its own git worktree, and asks before running tools (with a diff for edits). The title bar and the line under the message box show the project and its branch. Files, changes and a terminal are tabs beside the chat, or over it. Before an agent first runs in a folder, Facet lists what in it would run on its own (hooks, actions allowed without asking, the worktree setup script) and asks whether to trust it.
- **After the agent finishes** (Code mode): comment on a line of the diff and add it to your message, commit everything from Changes, push, create the pull request and follow its CI checks (with the GitHub CLI, `gh`), add the log of a failed check to your message, or open the folder in your editor. None of it calls a model.
- **Bots**: saved instructions an agent runs by itself, every hour, every day or on weekdays, or when you ask, with or without a folder. Each one has a face cut from Facet's own mark, in six shapes, whose facets come apart when you point at it. Making one is sending a message: click New bot and write what it does and when ("every day at 9am, ..."). With no time in it, it runs when you ask. Each bot is a contact at the foot of the list, with the last thing it said, and clicking its name opens its instructions and runs. They use your plan like a chat does and run while Facet is open (the tray counts). Each run is a new chat that only gets the end of the previous answer, so a bot does not grow more expensive over time, and a scheduled run waits while over 90% of a plan limit is used.
- **Teams**: give a goal to a lead and it splits it into tasks for the other agents. You edit and approve the plan, each task runs in its own chat (and its own git worktree, when the team has a git folder), and a board shows what is running, what needs you and what is done. At the end the lead reviews what came back. Every step is a normal turn on your plans.
  - **Your own agents**: write the members you want, in Edit team: a name, when the lead should call it, instructions and a model, or a sentence for Claude to write them from. They run on Claude and are kept as Claude Code's own agent files in `~/.claude/agents`, so they also work in the terminal, and the ones you already have show up, with those in `.claude/agents` of the folder you pick. Mix them with the other agents, or leave the whole team to Claude. From a file, Facet uses the name, description, instructions, tools, model and effort; other fields (hooks, MCP servers, skills, turn limits) are left out.
- **Permission modes** for Claude in Code mode, beside the model (`Ctrl+Shift+M`): always ask, accept edits, auto (safe actions go through) and **Plan**, where it reads and writes a plan without changing a file, and one button carries it out. **Task list**: when an ACP agent reports its plan, the step it is on shows above the message box.
- **Lean code** (on by default, Claude only): keeps the tools, your `CLAUDE.md` files and your subagents, and leaves out what weighs on every turn:
  - plugins and hooks are left out;
  - MCP servers come in only if you tick them in Settings → Behavior → MCP servers kept in the lean setup;
  - skills come in when you call them with `/name` in the message.
- **Compressed command output** with rtk in Code mode, for Claude and Codex, without touching your config.
- **Several chats at once**, up to 4 side by side (`Ctrl+T` adds one, `Ctrl+\` splits). The layout comes back when you reopen the app.
- **Ask more agents**: the first message of a new chat can also go to other agents, each one in its own pane, side by side.
- **Subagent cards**: each subagent Claude starts shows up in the chat with its task, what it is doing, its tools and its tokens.
- **Lighten context**: past 80k tokens the context ring turns amber. One click and, while the prompt cache is still warm, Claude summarizes the chat with its own `/compact`; when the cache is cold, the agent restarts with the chat's text only, without old tool output. After an hour idle (the cache is gone) Claude does this by itself, so a big chat is not written again at twice the price.
- **History** in SQLite, with search, rename, pin, archive, mark as unread, export to Markdown and rewind to a message. `Ctrl+F` finds text inside a chat, and an empty chat lists the ones worth picking up again. On Claude, regenerate, edit and rewind within 55 minutes resume the session at that point, so the agent keeps what it knew (tool output and reasoning) at the price of a cache read.
- **Import chats** you had in Claude Code or Codex: each one continues in its original folder, where it left off. The CLIs' own files are only read.
- **Continue with another agent** (title bar "…" → Continue with): copies the chat to another agent, same folder and worktree, with a short transcript of the recent messages. Useful when one plan hits its limit. Any reply can also continue in a new chat with the same agent, from that point.
- **Remote Control** on Claude chats (title bar "…" → Remote Control): continue the chat from the Claude app on your phone or at claude.ai/code, in the same Claude process, so a message from there costs the same as one sent here.
- **Cache-aware Claude**: switching the model with a big cached context warns that the next message rewrites it, and token counts weigh cache reads at each model's price. Two opt-in settings: summarize chats of 200k+ tokens before their cache expires, and web search plus your global `CLAUDE.md` in Chat.
- **Plan usage** for Claude and Codex (5h and 7d windows): a bar per agent at the foot of the list, and the ring in the message box for details and, on Claude, what weighs on your usage. OpenCode's weekly tokens and cost show in the ring too. All of it is read from what the CLIs report locally, with a notice when a window passes 80% and 95%. Facet never reads your auth tokens.
- **Pet and theme**: by default the mascot and the colors follow the agent. Settings → Appearance → Pet and theme pins one pet and its colors (say, Claude with the cat) whatever agent you chat with. Pets dress up on some dates of the year.
- **Model and reasoning effort** per agent, in one menu (`Ctrl+Shift+E` goes to the effort). Claude's top level is **Ultracode** (`--effort max`).
- **Command palette** (`Ctrl+K`): chats by title or by what was said in them, projects and every action. `Ctrl+Enter` opens a chat in a new pane, and `Ctrl+Shift+P` lists the actions alone.
- **Tray and notifications**: closing the window can keep Facet running in the tray (one instance only), and a system notification tells you when an agent waits for permission while you are elsewhere.
- **English or Brazilian Portuguese** UI (Settings → General → Language), with zoom on `Ctrl +` / `Ctrl −` / `Ctrl 0`.
- **Auto-update** from GitHub Releases on Windows, Linux and macOS, checked every half hour and downloaded in the background (see [docs/RELEASE.md](docs/RELEASE.md)).

## How much it saves

Your plan has 5-hour and weekly limits, and every token sent to the model counts. Facet only sends what the chat needs. Measured with the official CLIs:

<picture>
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/facet-savings-light.png">
  <img src=".github/assets/facet-savings-dark.png" alt="Terminal against Facet. Edit the project and test it (Code mode, 2 turns, Sonnet): $0.20 against $0.08, 60% less. Refactor, add 4 commands with tests and review (Code mode, 3 turns, Sonnet): $1.28 against $0.74, 42% less. Fixed context sent on every turn (Chat mode, Opus): about 61,500 tokens against about 1,900." width="100%">
</picture>

<details>
<summary>The same numbers as a table</summary>

**Code mode**, the same Claude on the same project, with the same prompts. Amounts are API prices, which is how plan limits are counted:

| Task | Terminal (`claude`) | Facet |
|---|---|---|
| Edit the project and test it, 2 turns (Sonnet) | $0.20 | **$0.08** (−60%) |
| Refactor, add 4 commands with tests and review, 3 turns (Sonnet) | $1.28 | **$0.74** (−42%) |
| The same, with "Subagents" off | — | **$0.53**, finished with 20 tests passing |

**Chat mode**, fixed context sent on every turn (Opus): terminal **~61,500 tokens**, Facet **~1,900**.

</details>

**Codex:** Facet costs the same as `codex` in Code mode (+1.5% on a "hi") and less in Chat (16,842 against 21,682 tokens). With rtk, shell commands come back shorter.

Against Orca 1.4.282, the first measurement gave 178,505 tokens on turn 1, against 166,832 for the terminal and 118,221 for Facet (Haiku).

The method, the Gemini numbers and the reason for each difference are in [docs/COMPARATIVO.md](docs/COMPARATIVO.md) (Portuguese).

## Install

Download the package for your system from the [latest release](https://github.com/di0rio/facet/releases/latest): Windows (NSIS/MSI), Linux (AppImage, `.deb`, `.rpm`) or macOS (Apple Silicon and Intel `.dmg`). After that the app updates itself. macOS builds are not notarized, so Gatekeeper asks once on first launch.

## Run from source

On Linux, Tauri needs WebKitGTK and its libraries (`webkit2gtk-4.1`, `libsoup-3.0`, `gtk+-3.0`, `librsvg`). Check the current list in the Tauri 2 docs. The first build takes a few minutes.

```bash
cargo run
```

On Linux, `scripts/install-desktop.sh` registers the built binary with the desktop, so the dock and Alt+Tab show Facet's logo (GNOME on Wayland only takes the icon from a `.desktop` entry).

Before committing (CI runs the same):

```bash
cargo fmt && cargo clippy --all-targets -- -D warnings && cargo test
```

## Licenses

Facet's code is MIT (see [LICENSE](LICENSE)). The exceptions:

- The Geist and Geist Mono fonts in `web/public/fonts/` are OFL 1.1 (Vercel) and ship inside the binary, so `Geist-LICENSE.txt` must ship with them.
- The Claude, Codex, Gemini and Grok logos in `web/index.html` come from [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT). The Cursor and OpenCode icons are Facet's own drawings. The trademarks belong to their companies and only identify each service.
- [rtk-oss](https://github.com/rtk-ai/rtk) 1.2.1 (Apache-2.0, the `rtk-oss` build, not the BUSL `rtk`) compresses shell output in Code mode with Claude (as a hook) and Codex (on its PATH, with a one-line instruction). `scripts/fetch-rtk.ps1` or `scripts/fetch-rtk.sh` download it (SHA256 checked) into `binaries/` (outside git), and it ships inside the app in `rtk/` with `LICENSE-rtk`. Without it Facet uses an `rtk` installed on PATH if that one supports `rtk hook claude`, and otherwise runs normally and skips rtk.
- Code highlighting uses [highlight.js](https://github.com/highlightjs/highlight.js) (BSD-3-Clause), from npm. The colors in `web/src/styles/hljs-facet.css` are Facet's.
- The first per-agent colors came from the `style.css` of [obsidian-prism](https://github.com/RMvdesi/obsidian-prism), which is GPL-3.0: only the values, never its HTML, CSS rules or JS. Today's are the companies' own (`web/src/styles/tokens.css`, sources in [DESIGN.md](DESIGN.md)). If this repo ever includes code from prism (JS, CSS, shaders, sprites), the whole repo has to become GPL-3.0.
