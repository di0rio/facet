// The settings view, over the first pane's chat.
import { Fragment, type ReactNode, useEffect, useState } from "react";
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

function Row({
  name,
  sub,
  tags,
  children,
  id,
}: {
  name: string;
  sub?: string;
  tags?: string[];
  children?: ReactNode;
  id?: string;
}) {
  return (
    <div className="s-row">
      <div className="s-text">
        <div className="s-name">
          {name}
          {/* Agent and mode names, the same in every language. */}
          {tags?.map((tag) => (
            <span className="s-tag" key={tag}>
              {tag}
            </span>
          ))}
        </div>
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

const OptRow = ({ o }: { o: Opt }) => (
  <Row name={m(o.name)} sub={m(o.sub)} tags={o.tags}>
    <PrefSwitch pref={o.pref} label={m(o.name)} def={o.def} />
  </Row>
);

// One section at a time, picked on the left: the whole list in one scroll was seven screens.
const SECTIONS = [
  ["general", "General"],
  ["agents", "Agents"],
  ["look", "Appearance"],
  ["behavior", "Behavior"],
  ["import", "Import"],
  ["keys", "Shortcuts"],
  ["about", "About"],
] as const;
type Section = (typeof SECTIONS)[number][0];

// Read at send time (state/actions.ts `picks`); these switches only persist the choice. Short
// copy on purpose: the scope tags say where each applies, and one note says when.
type Opt = { pref: string; name: string; sub: string; tags: string[]; def?: "on" | "off" };
const CONTEXT: Opt[] = [
  {
    pref: "autocompact",
    name: "Summarize long chats automatically",
    sub: "When a chat gets long, it is summarized so it keeps going.",
    tags: ["Claude"],
  },
  {
    pref: "lightenIdle",
    name: "Lighten after an hour idle",
    sub: "The cache expires after an hour: resume from the chat's text instead of paying to write it all again.",
    tags: ["Claude"],
  },
  // Off unless asked for: a summary for a chat the user never comes back to is spent for nothing.
  {
    pref: "idleCompact",
    name: "Summarize idle chats before the cache expires",
    sub: "Chats over 200k tokens, idle for 54 minutes. If you don't come back, the summary was spent for nothing.",
    tags: ["Claude"],
    def: "off",
  },
];
const REPLIES: Opt[] = [
  { pref: "terse", name: "Short replies", sub: "Asks for direct replies, to spend fewer tokens.", tags: [] },
  // Off unless asked for: it makes every Chat prompt bigger.
  {
    pref: "chatWeb",
    name: "Web and your instructions in Chat",
    sub: "Web search and your global CLAUDE.md, about 2k more tokens per chat. It never opens pages.",
    tags: ["Claude", "Chat"],
    def: "off",
  },
];
const CODE: Opt[] = [
  {
    pref: "autoMode",
    name: "Auto mode",
    sub: "A safety check approves routine actions; risky ones still ask.",
    tags: ["Claude"],
  },
  {
    pref: "leanCode",
    name: "Lean code",
    sub: "Leaves out your plugins, hooks and MCP servers; keeps the tools and your CLAUDE.md.",
    tags: ["Claude"],
  },
  {
    pref: "subagents",
    name: "Subagents",
    sub: "Each one starts from zero: worth it on a cheaper model like Sonnet.",
    tags: ["Claude"],
  },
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
  const [section, setSection] = useState<Section>(() => {
    const at = ui.getState().settingsAt;
    return SECTIONS.some(([k]) => k === at) ? (at as Section) : "general";
  });
  useEffect(() => {
    // Read once, by the initial section above: the next open starts from General again.
    ui.setState({ settingsAt: undefined });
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

  const title = m(SECTIONS.find(([k]) => k === section)?.[1] ?? "General");
  return (
    <section className="settings" id="settings" aria-labelledby="settings-title">
      <div className="settings-inner">
        <nav className="s-nav" aria-label={t.common.settings}>
          <h2 id="settings-title">{t.common.settings}</h2>
          {SECTIONS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="s-nav-item"
              aria-current={section === key ? "page" : undefined}
              onClick={() => setSection(key)}
            >
              {m(label)}
            </button>
          ))}
        </nav>

        <div className="s-page">
          {/* Outside the keyed part: its autofocus runs once, when the view opens, and not on every
              section switch (that would pull the focus off the section list). */}
          <div className="settings-head">
            <h3>{title}</h3>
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
          <div className="s-body" key={section}>
            {section === "general" && (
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
            )}

            {section === "agents" && (
              <>
                <div className="s-card glass" id="agent-rows">
                  <AgentRows />
                </div>
                <p className="s-note">
                  {m("The default model applies to new chats. Sonnet and Haiku use less of the plan than Opus.")}
                </p>
              </>
            )}

            {section === "look" && (
              <div className="s-card glass">
                <Row name={m("Pet and theme")} sub={m("By default both follow the agent you pick.")}>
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
                <Row name={m("Mascot")} sub={m("The little pet on top of the message box.")}>
                  <PrefSwitch
                    pref="mascot"
                    label={m("Mascot")}
                    onChange={(on) => (root.dataset.mascot = on ? "on" : "off")}
                  />
                </Row>
                <Row name={m("Seasonal outfits")} sub={m("The pet dresses up on holidays.")}>
                  <PrefSwitch
                    pref="outfits"
                    label={m("Seasonal outfits")}
                    onChange={(on) => (root.dataset.outfits = on ? "on" : "off")}
                  />
                </Row>
                <Row name={m("Animated background")} sub={m("Character field behind the home screen.")}>
                  <PrefSwitch
                    pref="glyphs"
                    label={m("Animated background")}
                    onChange={(on) => (root.dataset.glyphs = on ? "on" : "off")}
                  />
                </Row>
                <Row
                  name={m("Show cards on the home screen")}
                  sub={m("Activity and plan usage above the message box.")}
                >
                  <PrefSwitch
                    pref="homeCards"
                    label={m("Show cards on the home screen")}
                    onChange={(on) => (root.dataset.homeCards = on ? "on" : "off")}
                  />
                </Row>
              </div>
            )}

            {section === "behavior" && (
              <>
                <p className="s-lede">{m("Changes apply from the next message.")}</p>
                <h4 className="s-label">{m("Context and cache")}</h4>
                <div className="s-card glass">
                  {CONTEXT.map((o) => (
                    <OptRow key={o.pref} o={o} />
                  ))}
                </div>
                <h4 className="s-label">{m("Replies")}</h4>
                <div className="s-card glass">
                  {REPLIES.map((o) => (
                    <OptRow key={o.pref} o={o} />
                  ))}
                </div>
                <h4 className="s-label">{m("Code mode")}</h4>
                <div className="s-card glass">
                  {CODE.map((o) => (
                    <Fragment key={o.pref}>
                      <OptRow o={o} />
                      {/* Its servers right under it: they only matter while it is on. */}
                      {o.pref === "leanCode" && <LeanMcps />}
                    </Fragment>
                  ))}
                  <Row
                    name={m("Compress command output (rtk)")}
                    sub={
                      rtk
                        ? m("Shortens what git, tests and builds print before the model reads it.")
                        : t.agents.rtkMissing
                    }
                    tags={["Claude", "Codex"]}
                  >
                    <PrefSwitch
                      pref="rtk"
                      label={m("Compress command output (rtk)")}
                      disabled={!rtk}
                      checked={rtk ? undefined : false}
                    />
                  </Row>
                </div>
                <p className="s-note">{m("Lean code and Subagents apply from the first message of each chat.")}</p>
              </>
            )}

            {section === "import" && (
              <>
                <p className="s-lede">
                  {m(
                    "Brings chats you had in Claude Code or Codex into Facet. Each one continues in its original folder, where it left off. The CLIs' own files are only read.",
                  )}
                </p>
                <div className="s-card glass" id="import-card">
                  <Import />
                </div>
              </>
            )}

            {section === "keys" && (
              <div className="s-card glass">
                {SHORTCUTS.map(([name, keys]) => (
                  <div className="s-row" key={name}>
                    <span className="s-name">{m(name)}</span>
                    <span className="s-keys">
                      {keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {section === "about" && (
              <div className="s-card glass">
                <div className="s-row">
                  <div className="s-text">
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
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
