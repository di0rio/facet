// The model chip and its menu: the agent's models and, when there are several, its accounts.
import { Menu } from "@base-ui/react/menu";
import { useRef } from "react";
import { AGENT_NAMES } from "../../lib/agents";
import { cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { addNotice, pickAccount, pickAccountEverywhere, pickedAccount } from "../../state/actions";
import { type Option, pickedModel, setPick } from "../../state/catalog";
import { ctxById, getEntry, updateEntry } from "../../state/chats";
import { useCatalog, useEntry, usePane } from "../../state/hooks";
import { getPane, paneAgent } from "../../state/panes";
import { Fit } from "../Fit";
import { Icon } from "../Icon";
import { usePaneLook } from "../Pane";

/** The chip's label: what the agent says it runs, else the pick. */
export function useModelLabel(paneKey: number) {
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const running = useEntry(conv, (e) => e?.model?.name ?? null);
  const options = useCatalog((s) => s.models[agent]);
  useCatalog((s) => s.picks);
  const picked = pickedModel(agent);
  const option = options.find((o) => o.value === picked);
  return running ?? option?.chip ?? option?.name ?? t.common.defaultModel;
}

// Claude's prompt cache belongs to one model: after a switch the next message sends the whole
// context again at the cache-write price (twice fresh input). Said when the pick is made, so it
// can be undone. Only with a context this run of the app saw, still cached and worth the line.
function warnModelSwitch(paneKey: number, pick: string) {
  const p = getPane(paneKey);
  const e = p && getEntry(p.conv);
  const ctx = p?.openId ? ctxById.get(p.openId) : undefined;
  if (!p || paneAgent(p) !== "claude" || !ctx?.at || !pick || pick === e?.model?.value) return;
  if (Date.now() - ctx.at > 60 * 60 * 1000 || ctx.used < 20000) return;
  addNotice(paneKey, t.app.modelSwitchCost({ k: Math.round(ctx.used / 1000) }));
}

export function ModelMenu({
  paneKey,
  open,
  setOpen,
}: {
  paneKey: number;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const accountPick = usePane(paneKey, (p) => p.accountPick[agent]);
  const options = useCatalog((s) => s.models[agent]);
  const accounts = useCatalog((s) => s.accounts[agent]);
  useCatalog((s) => s.picks);
  const label = useModelLabel(paneKey);
  const look = usePaneLook(paneKey);
  const chip = useRef<HTMLButtonElement>(null);

  const empty = options.length === 0 && accounts.length <= 1;
  const picked = { model: pickedModel(agent), account: accountPick ?? pickedAccount(getPane(paneKey), agent) };

  const pickModel = (value: string) => {
    warnModelSwitch(paneKey, value);
    setPick("model", agent, value);
    // Until the agent confirms on the next message, show the pick, not the old one.
    updateEntry(conv, (e) => ({ ...e, model: null }));
  };

  const items = (title: string, list: Option[]) =>
    list.length > 0 && (
      <>
        <div className="menu-label">{title}</div>
        {list.map((o) => (
          <Menu.RadioItem
            key={o.value}
            value={o.value}
            closeOnClick
            className={cx("menu-item", o.sub && "two-line")}
            data-tip={o.tip}
          >
            {o.sub ? (
              <span className="mi-text">
                <span className="mi-label">{o.name}</span>
                <span className="mi-sub">{o.sub}</span>
              </span>
            ) : (
              // One line, cut with an ellipsis: ACP model names can be long.
              <span className="mi-label" title={o.tip ? undefined : o.name}>
                {o.name}
              </span>
            )}
            <Icon id="i-check" className="tick" />
          </Menu.RadioItem>
        ))}
      </>
    );

  return (
    <Menu.Root open={open} onOpenChange={(o) => setOpen(o && !empty)}>
      <Menu.Trigger
        className="model-chip"
        ref={chip}
        id="model-chip"
        // Not `disabled`: the tooltip says why there is nothing to pick yet.
        aria-disabled={empty}
        data-label={label}
        data-tip={empty ? t.app.modelsAfterFirst({ agent: AGENT_NAMES[agent] }) : label}
      >
        <Icon id={`g-${agent}`} className="glyph" />
        <Fit id="model-name" text={label} all={options.filter((o) => !o.older).map((o) => o.chip ?? o.name)} />
        <Icon id="i-chevron" className="chev" />
      </Menu.Trigger>
      <Menu.Portal keepMounted>
        <Menu.Positioner className="bu-pos" data-agent={look} side="top" align="end" sideOffset={10}>
          {/* Named, not the default: the effort menu opens this one too, and its button is gone by then. */}
          <Menu.Popup className="menu glass model-menu" aria-label={t.app.model} finalFocus={chip}>
            <Menu.RadioGroup value={picked.model} onValueChange={pickModel}>
              {items(
                t.app.model,
                options.filter((o) => !o.older),
              )}
              {items(
                t.app.olderVersions,
                options.filter((o) => o.older),
              )}
            </Menu.RadioGroup>
            {/* Only worth a section when there is a choice. */}
            {accounts.length > 1 && (
              <>
                <Menu.RadioGroup value={picked.account} onValueChange={(id) => pickAccount(paneKey, agent, id)}>
                  {items(
                    t.app.account,
                    accounts.map((a) => ({ value: a.id, name: a.label })),
                  )}
                </Menu.RadioGroup>
                <Menu.Item
                  className="menu-item all-panes"
                  data-tip={t.app.accountEverywhereTip}
                  onClick={() => pickAccountEverywhere(agent, picked.account)}
                >
                  {t.app.accountEverywhere}
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
