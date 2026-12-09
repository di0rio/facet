// The settings view, over the first pane's chat.
import { type ReactNode, useEffect, useState } from "react";
import { appVersion, invoke } from "../../lib/api";
import { LANG, m, t } from "../../lib/i18n";
import { prefs } from "../../lib/storage";
import { syncTray, type TrayState } from "../../lib/tray";
import { bumpPicks } from "../../state/catalog";
import { layout } from "../../state/panes";
import { ui } from "../../state/ui";
import { Icon } from "../Icon";
import { UpdateCheck } from "../Updater";
import { AgentRows } from "./Agents";
import { PrefSwitch, Select } from "./Controls";
import { Import } from "./Import";

const root = document.documentElement;

function Row({ name, sub, children, id }: { name: string; sub?: string; children?: ReactNode; id?: string }) {
  return (
    <div className="s-row">
      <div>
        <div className="s-name">{name}</div>
        {sub && (
          <div className="s-sub" id={id}>
            {sub}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

// Read at send time (state/actions.ts `picks`); these switches only persist the choice.
const SWITCHES: [pref: string, name: string, sub: string, def?: "on" | "off"][] = [
  [
    "autocompact",
    "Summarize long chats automatically",
    "Claude only. When the chat gets long, it summarizes it by itself to keep going without running out of context.",
  ],
  [
    "lightenIdle",
    "Lighten after an hour idle",
    "Claude only. Past an hour the prompt cache expires, and resuming a big chat writes all of it again at twice the price. Instead, the agent restarts from the chat's text, without old tool output.",
  ],
  // Off unless asked for: a summary for a chat the user never comes back to is spent for nothing.
  [
    "idleCompact",
    "Summarize idle chats before the cache expires",
    "Claude only. A chat over 200k tokens left idle for 54 minutes is summarized while its cache still holds, so coming back writes the summary instead of all of it. If you don't come back, the summary was spent for nothing.",
    "off",
  ],
  // Off unless asked for: it makes every Chat prompt bigger.
  [
    "chatWeb",
    "Web and your instructions in Chat",
    "Claude only. Chat can search the web and follows your global CLAUDE.md. It does not open pages: a page could make it send your chat to another site. Each chat's prompt grows by about 2k tokens, and every search brings its results into the context. Applies from the next message (it restarts the process).",
    "off",
  ],
  [
    "terse",
    "Short replies",
    "Asks the agents for direct replies, no fluff, to spend fewer tokens. Applies from the next message (on Claude, it restarts the process).",
  ],
  [
    "autoMode",
    "Auto mode",
    "Claude only, Code mode. A safety check approves routine actions on its own, so Claude asks less; risky ones still ask.",
  ],
  [
    "leanCode",
    "Lean code",
    "Claude only, Code mode. Leaves out your Claude Code plugins, hooks and MCP servers (each one costs tokens every turn) and keeps the tools and your global CLAUDE.md. Applies from the first message of each chat.",
  ],
  [
    "subagents",
    "Subagents",
    "Claude only, lean Code mode. Each subagent starts from zero (tens of thousands of tokens), which pays off when it runs on a cheaper model like Sonnet. Off, Claude does the work itself. Applies from the first message of each chat.",
  ],
];

const PETS = [
  ["", "Follow the agent"],
  ["claude", "Clawd (Claude)"],
  ["codex", "Bit, robot (Codex)"],
  ["gemini", "Duo, spirit (Gemini)"],
  ["grok", "Breu, cat (Grok)"],
  ["cursor", "Cubo (Cursor)"],
  ["opencode", "Prompt, terminal (OpenCode)"],
];

const SHORTCUTS: [string, string[]][] = [
  ["New chat", ["Ctrl", "N"]],
  ["Toggle sidebar", ["Ctrl", "B"]],
  ["Search chats", ["Ctrl", "K"]],
  ["New pane", ["Ctrl", "T"]],
  ["Switch agent (new chat)", ["Ctrl", "1–6"]],
  ["Open settings", ["Ctrl", ","]],
  ["Stop the reply", ["Esc"]],
  ["Open and close the terminal", ["Ctrl", "`"]],
  ["Copy the last reply", ["Ctrl", "Shift", "C"]],
];

function LeanMcps() {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    invoke<string[]>("lean_mcps")
      .then(setNames)
      .catch(() => {});
  }, []);
  const [picked, setPicked] = useState(() => new Set(prefs.json<string[]>("facet.leanCode.mcps", [])));
  if (!names.length) return null;
  return (
    <div className="s-row" id="lean-mcps-row">
      <div>
        <div className="s-name">{m("MCP servers in lean mode")}</div>
        <div className="s-sub">{m("Check the ones to keep; the others are left out.")}</div>
        <div className="s-checks">
          {names.map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                checked={picked.has(n)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(n);
                  else next.delete(n);
                  setPicked(next);
                  prefs.set("facet.leanCode.mcps", JSON.stringify([...next]));
                }}
              />{" "}
              {n}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Settings() {
  const [version, setVersion] = useState("");
  const [rtk, setRtk] = useState(true);
  const [pet, setPet] = useState(prefs.get("facet.pet") ?? "");
  const [tray, setTray] = useState<TrayState | null>(null);
  useEffect(() => {
    syncTray()
      .then(setTray)
      .catch(() => {});
    appVersion()
      .then((v) => setVersion(`v${v}`))
      .catch(() => {});
    // Without the bundled binary there is nothing to switch on: say so instead of pretending.
    invoke<boolean>("rtk_available")
      .then(setRtk)
      .catch(() => {});
  }, []);
  const close = () => ui.setState({ settings: false });
  // Esc closes the view; the selects and menus inside take their own Esc first. Settings lives in
  // pane 0: an Esc meant for another pane (stop its reply) or for an open dialog is not ours.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || layout.getState().focused !== 0) return;
      if (document.querySelector("dialog[open]")) return;
      ui.setState({ settings: false });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section className="settings" id="settings" aria-labelledby="settings-title">
      <div className="settings-inner">
        <div className="settings-head">
          <h2 id="settings-title">{t.common.settings}</h2>
          <button
            className="icon-btn"
            type="button"
            aria-label={m("Close settings")}
            data-tip={m("Close (Esc)")}
            onClick={close}
            // biome-ignore lint/a11y/noAutofocus: the view takes the focus when it opens, as before
            autoFocus
          >
            <Icon id="w-close" />
          </button>
        </div>

        <h3 className="s-label">{m("Agents")}</h3>
        <div className="s-card glass" id="agent-rows">
          <AgentRows />
        </div>
        <p className="s-note">
          {m("The default model applies to new chats. Sonnet and Haiku use less of the plan than Opus.")}
        </p>

        <h3 className="s-label">{m("Import chats")}</h3>
        <div className="s-card glass" id="import-card">
          <Import />
        </div>
        <p className="s-note">
          {m(
            "Brings chats you had in Claude Code or Codex into Facet. Each one continues in its original folder, where it left off. The CLIs' own files are only read.",
          )}
        </p>

        <h3 className="s-label">{m("Interface")}</h3>
        <div className="s-card glass">
          <Row name={m("Language")} sub={m("The window reloads to apply it.")}>
            <Select
              value={LANG}
              label={m("Language")}
              choices={[
                { value: "en", label: "English" },
                { value: "pt", label: "Português (Brasil)" },
              ]}
              onChange={(v) => {
                // Every string was resolved at load, so a switch reloads.
                prefs.set("facet.lang", v);
                location.reload();
              }}
            />
          </Row>
          <Row name={m("Animated background")} sub={m("Character field behind the home screen.")}>
            <PrefSwitch
              pref="glyphs"
              label={m("Animated background")}
              onChange={(on) => (root.dataset.glyphs = on ? "on" : "off")}
            />
          </Row>
          <Row name={m("Show cards on the home screen")} sub={m("Activity and plan usage above the message box.")}>
            <PrefSwitch
              pref="homeCards"
              label={m("Show cards on the home screen")}
              onChange={(on) => (root.dataset.homeCards = on ? "on" : "off")}
            />
          </Row>
          <Row name={m("Mascot")} sub={m("The little pet on top of the message box.")}>
            <PrefSwitch
              pref="mascot"
              label={m("Mascot")}
              onChange={(on) => (root.dataset.mascot = on ? "on" : "off")}
            />
          </Row>
          <Row name={m("Seasonal outfits")} sub={m("The pet dresses up on holidays and goes back to normal after.")}>
            <PrefSwitch
              pref="outfits"
              label={m("Seasonal outfits")}
              onChange={(on) => (root.dataset.outfits = on ? "on" : "off")}
            />
          </Row>
          <Row
            name={m("Pet and theme")}
            sub={m("Keeps one pet and its colors with every agent. By default both follow the agent you pick.")}
          >
            <Select
              value={pet}
              label={m("Pet and theme")}
              choices={PETS.map(([value, label]) => ({ value, label: m(label) }))}
              onChange={(v) => {
                prefs.set("facet.pet", v);
                setPet(v);
                bumpPicks(); // every pane's look follows
              }}
            />
          </Row>
          {SWITCHES.map(([pref, name, sub, def]) => (
            <Row key={pref} name={m(name)} sub={m(sub)}>
              <PrefSwitch pref={pref} label={m(name)} def={def} />
            </Row>
          ))}
          <LeanMcps />
          <Row
            name={m("Compress command output (rtk)")}
            sub={
              rtk
                ? m("Code mode, Claude and Codex. Shortens what git, tests and builds print before the model reads it.")
                : t.agents.rtkMissing
            }
          >
            <PrefSwitch
              pref="rtk"
              label={m("Compress command output (rtk)")}
              disabled={!rtk}
              checked={rtk ? undefined : false}
            />
          </Row>
          <Row
            name={m("Cost per model")}
            sub={m("Opus uses more of your plan than Sonnet and Haiku. Switch the model in the message box.")}
          />
        </div>

        <h3 className="s-label">{m("Notifications")}</h3>
        <div className="s-card glass">
          <Row
            name={m("Notify when the reply finishes")}
            sub={m("System notification, only when the window is out of focus.")}
          >
            <PrefSwitch pref="notify" label={m("Notify when the reply finishes")} />
          </Row>
          <Row
            name={m("Keep running in the tray")}
            sub={
              tray && !tray.available
                ? m("Your desktop shows no tray icons, so closing the window quits Facet.")
                : m(
                    "Closing the window leaves Facet in the system tray, so a reply keeps going. Quit from the tray icon.",
                  )
            }
          >
            <PrefSwitch
              pref="tray"
              label={m("Keep running in the tray")}
              checked={!!tray?.available && tray.close}
              disabled={!tray?.available}
              onChange={(on) => {
                setTray((s) => s && { ...s, close: on });
                syncTray()
                  .then(setTray)
                  .catch(() => {});
              }}
            />
          </Row>
        </div>

        <h3 className="s-label">{m("Shortcuts")}</h3>
        <div className="s-card glass">
          {SHORTCUTS.map(([name, keys]) => (
            <div className="s-row" key={name}>
              <span className="s-name">{m(name)}</span>
              <span>
                {keys.map((k, i) => (
                  <span key={k}>
                    {i > 0 && " "}
                    <kbd>{k}</kbd>
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>

        <h3 className="s-label">{m("About")}</h3>
        <div className="s-card glass">
          <div className="s-row">
            <div>
              <div className="s-name">
                Facet <span id="app-version">{version}</span>
              </div>
              <div className="s-sub">
                {m("Credentials stay in each CLI's own files; Facet never reads or stores tokens.")}
              </div>
            </div>
          </div>
          <UpdateCheck />
        </div>
      </div>
    </section>
  );
}
