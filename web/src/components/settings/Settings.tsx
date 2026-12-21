// The settings view, over the first pane's chat.
import { type ReactNode, useEffect, useState } from "react";
import { appVersion, invoke } from "../../lib/api";
import { focusIfLost } from "../../lib/focus";
import { LANG, m, t } from "../../lib/i18n";
import { prefs } from "../../lib/storage";
import { syncTray, type TrayState } from "../../lib/tray";
import { permissionPick } from "../../state/actions";
import { bumpPicks } from "../../state/catalog";
import { layout } from "../../state/panes";
import { ui } from "../../state/ui";
import { Icon } from "../Icon";
import { UpdateCheck } from "../Updater";
import { AgentRows } from "./Agents";
import { Bots } from "./Bots";
import { PrefSwitch, Select } from "./Controls";
import { Import } from "./Import";

const root = document.documentElement;

function Row({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <div className="s-row">
      <span className="s-name">{name}</span>
      {children}
    </div>
  );
}

const OptRow = ({ o }: { o: Opt }) => (
  <Row name={m(o.name)}>
    <PrefSwitch pref={o.pref} label={m(o.name)} def={o.def} />
  </Row>
);

// One section at a time, picked on the left: the whole list in one scroll was seven screens.
const SECTIONS = [
  ["general", "General"],
  ["agents", "Agents"],
  ["bots", "Bots"],
  ["look", "Appearance"],
  ["behavior", "Behavior"],
  ["import", "Import"],
  ["keys", "Shortcuts"],
  ["about", "About"],
] as const;
type Section = (typeof SECTIONS)[number][0];

// Read at send time (state/actions.ts `picks`); these switches only persist the choice. Grouped by
// who they reach, and named by what they do, so no row needs a description.
type Opt = { pref: string; name: string; def?: "on" | "off" };
const CLAUDE: Opt[] = [
  { pref: "autocompact", name: "Summarize long chats automatically" },
  { pref: "lightenIdle", name: "Trim the context after an hour idle" },
  // Off unless asked for: a summary for a chat the user never comes back to is spent for nothing.
  { pref: "idleCompact", name: "Summarize big chats left idle", def: "off" },
  // Off unless asked for: it makes every Chat prompt bigger.
  { pref: "chatWeb", name: "Web search and global instructions in Chat", def: "off" },
];
const CLAUDE_CODE: Opt[] = [
  { pref: "subagents", name: "Subagents in new chats" },
  { pref: "leanCode", name: "Lean setup in new chats" },
];

// Saved over the old on/off switch, so what the user had stays.
const PERMISSIONS = { auto: "on", edits: "edits", ask: "off" } as const;
function PermissionRow() {
  const [pick, setPick] = useState(permissionPick);
  return (
    <Row name={m("Permissions")}>
      <Select
        value={pick}
        label={m("Permissions")}
        choices={[
          { value: "auto", label: m("Approve safe actions") },
          { value: "edits", label: m("Approve file edits") },
          { value: "ask", label: m("Always ask") },
        ]}
        onChange={(v) => {
          prefs.set("facet.autoMode", PERMISSIONS[v as keyof typeof PERMISSIONS]);
          setPick(permissionPick());
        }}
      />
    </Row>
  );
}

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
  ["Leave the terminal", ["Ctrl", "Tab"]],
  ["Copy the last reply", ["Ctrl", "Shift", "C"]],
];

// `names` is null until the list arrives. The row and one line of servers are there from the start, or
// the options under it moved down when they came.
function LeanMcps({ names }: { names: string[] | null }) {
  const [picked, setPicked] = useState(() => new Set(prefs.json<string[]>("facet.leanCode.mcps", [])));
  return (
    <div className="s-row" id="lean-mcps-row">
      {/* Shown even when empty: an extra account has its own servers, and a missing row read as if
          Facet had no MCP option at all. */}
      <span className="s-name">{m("MCP servers kept in the lean setup")}</span>
      {names?.length ? (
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
      ) : (
        <span className="s-value">{names ? m("None") : "—"}</span>
      )}
    </div>
  );
}

export function Settings() {
  const [version, setVersion] = useState("");
  const [rtk, setRtk] = useState(false);
  const [pet, setPet] = useState(prefs.get("facet.pet") ?? "");
  const [tray, setTray] = useState<TrayState | null>(null);
  const [mcps, setMcps] = useState<string[] | null>(null);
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
    // Without the binary there is nothing to switch on, so the row only shows once it is found.
    invoke<boolean>("rtk_available")
      .then(setRtk)
      .catch(() => {});
    // Read when the view opens, so Behavior usually has it by the time it is picked.
    invoke<string[]>("lean_mcps")
      .then(setMcps)
      .catch(() => {});
  }, []);
  // Read while drawing: by the time an effect runs, the close button below already has the focus.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => () => focusIfLost(() => opener), [opener]);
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
              <div className="s-card">
                <Row name={m("Language")}>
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
                <Row name={m("Notify when a reply finishes in the background")}>
                  <PrefSwitch pref="notify" label={m("Notify when a reply finishes in the background")} />
                </Row>
                {/* Only where the desktop has a tray: a switch that can't work needs an excuse. */}
                {tray?.available && (
                  <Row name={m("Keep running in the tray when closed")}>
                    <PrefSwitch
                      pref="tray"
                      label={m("Keep running in the tray when closed")}
                      checked={tray.close}
                      onChange={(on) => {
                        setTray((s) => s && { ...s, close: on });
                        syncTray()
                          .then(setTray)
                          .catch(() => {});
                      }}
                    />
                  </Row>
                )}
              </div>
            )}

            {section === "agents" && (
              <div className="s-card" id="agent-rows">
                <AgentRows />
              </div>
            )}

            {section === "bots" && <Bots />}
            {section === "look" && (
              <div className="s-card">
                <Row name={m("Pet and theme")}>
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
                <Row name={m("Mascot")}>
                  <PrefSwitch
                    pref="mascot"
                    label={m("Mascot")}
                    onChange={(on) => (root.dataset.mascot = on ? "on" : "off")}
                  />
                </Row>
                <Row name={m("Seasonal outfits")}>
                  <PrefSwitch
                    pref="outfits"
                    label={m("Seasonal outfits")}
                    onChange={(on) => (root.dataset.outfits = on ? "on" : "off")}
                  />
                </Row>
              </div>
            )}

            {section === "behavior" && (
              <>
                <h4 className="s-label">{m("All agents")}</h4>
                <div className="s-card">
                  <OptRow o={{ pref: "terse", name: "Short replies" }} />
                </div>
                <h4 className="s-label">Claude</h4>
                <div className="s-card">
                  {CLAUDE.map((o) => (
                    <OptRow key={o.pref} o={o} />
                  ))}
                </div>
                <h4 className="s-label">{m("Claude in Code mode")}</h4>
                <div className="s-card">
                  <PermissionRow />
                  {CLAUDE_CODE.map((o) => (
                    <OptRow key={o.pref} o={o} />
                  ))}
                  {/* Right under the lean setup: they only matter while it is on. */}
                  <LeanMcps names={mcps} />
                </div>
                {rtk && (
                  <>
                    <h4 className="s-label">{m("Claude and Codex in Code mode")}</h4>
                    <div className="s-card">
                      <OptRow o={{ pref: "rtk", name: "Compress command output" }} />
                    </div>
                  </>
                )}
              </>
            )}

            {section === "import" && (
              <div className="s-card" id="import-card">
                <Import />
              </div>
            )}

            {section === "keys" && (
              <div className="s-card">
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
              <div className="s-card">
                <div className="s-row">
                  <span className="s-name">Facet</span>
                  <span className="s-value" id="app-version">
                    {version}
                  </span>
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
