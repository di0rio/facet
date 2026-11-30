# Facet

**English** · [Português (Brasil)](README.pt-BR.md)

A desktop client in Rust (Tauri) to chat with Claude, Codex, Gemini, Grok, Cursor and OpenCode in one window, as a replacement for the Claude desktop app. The look follows [obsidian-prism](https://github.com/RMvdesi/obsidian-prism).

Facet never calls the model APIs. It runs each vendor's official CLI as a child process and talks to it over ACP (Agent Client Protocol), or over `claude`'s headless stream-json. Each agent uses its owner's own paid plan, the way each vendor's terms allow. The reasoning is in [docs/PLANO.md](docs/PLANO.md) (Portuguese).

Personal, open-source project (MIT, see [LICENSE](LICENSE)). Facet is not affiliated with Anthropic, OpenAI, Google, xAI, Anysphere or the OpenCode team. Everyone uses their own accounts and follows each service's terms.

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
- **Code mode**: the agent works in a folder you pick, optionally in its own git worktree, and asks before running tools (with a diff for edits). Side panel with files, changes and a terminal.
- **History** in SQLite, with search, rename, export to Markdown and rewind to a message.
- **Plan usage** for Claude (5h and 7d windows) and Codex, read from what the CLIs report locally. Facet never reads tokens.
- **Model and reasoning effort** per agent. Claude's top level is **Ultracode** (`--effort max`).
- **English or Brazilian Portuguese** UI (Settings → Interface → Language).
- **Auto-update** from GitHub Releases on Windows and Linux (see [docs/RELEASE.md](docs/RELEASE.md)).

## How much it saves

Your plan has 5-hour and weekly limits, and every token sent to the model counts. Facet only sends what the chat needs. Measured with the official CLIs:

| | Terminal (`claude`) | Orca | Facet |
|---|---|---|---|
| Chat, fixed context per turn (Opus) | ~61,500 | not measured | **~1,900** |
| Code, 1st turn (Haiku) | 166,832 | 178,505 | **118,221** |
| Code, 2nd turn (Haiku) | 60,059 | 61,895 | **40,113** |

The method, the Codex and Gemini numbers and the reason for each difference are in [docs/COMPARATIVO.md](docs/COMPARATIVO.md) (Portuguese).

## Run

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

- The Inter font in `ui/fonts/` is OFL 1.1 and ships inside the binary, so `Inter-LICENSE.txt` must ship with it. The same goes for Instrument Serif (OFL 1.1, greeting and headings) with `InstrumentSerif-LICENSE.txt`.
- The Claude, Codex, Gemini and Grok logos in `ui/index.html` come from [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT). The Cursor and OpenCode icons are Facet's own drawings. The trademarks belong to their companies and only identify each service.
- [rtk-oss](https://github.com/rtk-ai/rtk) 1.2.1 (Apache-2.0, the `rtk-oss` build, not the BUSL `rtk`) compresses shell output in Code mode with Claude. `scripts/fetch-rtk.ps1` or `scripts/fetch-rtk.sh` download it (SHA256 checked) into `binaries/` (outside git), and it ships inside the app in `rtk/` with `LICENSE-rtk`. Without it Facet uses an `rtk` installed on PATH if that one supports `rtk hook claude`, and otherwise runs normally and skips rtk.
- Code highlighting uses [highlight.js](https://github.com/highlightjs/highlight.js) 11.9.0 (BSD-3-Clause), vendored in `ui/vendor/highlight.js` with `highlight.LICENSE`. The colors in `ui/vendor/hljs-facet.css` are Facet's.
- The colors, glass, shadows, rim gradient and animation curves in `ui/style.css` come from obsidian-prism's `style.css`, which is GPL-3.0. Only the values were reused; the HTML, CSS rules and JS are Facet's. If this repo ever includes code from prism (JS, CSS, shaders, sprites), the whole repo has to become GPL-3.0.
