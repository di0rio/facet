// "Ask more agents": the same first message goes to other agents too, each in a pane of its own,
// so their answers sit side by side. Chat only: in Código they would all edit one folder at once.
import { Menu } from "@base-ui/react/menu";
import { AGENT_NAMES, AGENTS, type Agent } from "../../lib/agents";
import { t } from "../../lib/i18n";
import { useAgentStates } from "../../state/agents";
import { useLayout, usePane } from "../../state/hooks";
import { leaves, MAX_PANES, setPane } from "../../state/panes";
import { Icon } from "../Icon";

export function AlsoAsk({ paneKey }: { paneKey: number }) {
  const agent = usePane(paneKey, (p) => p.agent);
  const picked = usePane(paneKey, (p) => p.alsoAsk);
  const panes = useLayout(() => leaves().length);
  const states = useAgentStates();
  const room = MAX_PANES - panes;
  const others = AGENTS.filter((a) => a !== agent && states[a] === "ok");
  if (!others.length) return null;
  const toggle = (a: Agent) =>
    setPane(paneKey, (p) => ({
      alsoAsk: p.alsoAsk.includes(a) ? p.alsoAsk.filter((x) => x !== a) : [...p.alsoAsk, a],
    }));
  const label = picked.length ? t.app.alsoAskN({ n: String(picked.length) }) : t.app.alsoAsk;
  return (
    <Menu.Root>
      <Menu.Trigger
        className="icon-btn round also-ask"
        data-on={picked.length ? "" : undefined}
        aria-label={label}
        data-tip={room > 0 ? label : t.split.full}
        disabled={room <= 0 && !picked.length}
      >
        <Icon id="i-split" />
        {picked.length > 0 && <i className="also-count">{picked.length}</i>}
      </Menu.Trigger>
      <Menu.Portal keepMounted>
        <Menu.Positioner className="bu-pos" side="top" align="start" sideOffset={8}>
          <Menu.Popup className="menu glass also-menu" aria-label={t.app.alsoAsk}>
            <div className="menu-label">{t.app.alsoAskHead}</div>
            {others.map((a) => {
              const on = picked.includes(a);
              return (
                <Menu.CheckboxItem
                  key={a}
                  className="menu-item"
                  checked={on}
                  closeOnClick={false}
                  // One pane per extra agent: past the window's room, only unticking is left.
                  disabled={!on && picked.length >= room}
                  onCheckedChange={() => toggle(a)}
                >
                  <Icon id={`g-${a}`} className="glyph" />
                  {AGENT_NAMES[a]}
                  <Menu.CheckboxItemIndicator className="tick-wrap" keepMounted>
                    <Icon id="i-check" className="tick" />
                  </Menu.CheckboxItemIndicator>
                </Menu.CheckboxItem>
              );
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
