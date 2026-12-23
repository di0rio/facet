// The model chip and its menu: the agent's models, its accounts when there are several and, always
// in sight at the foot, the reasoning effort.
import { useRef, useState } from "react";
import { AGENT_NAMES } from "../../lib/agents";
import { cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { addNotice, pickAccount, pickAccountEverywhere, pickedAccount } from "../../state/actions";
import { loadClaudeCatalog, type Option, pickedModel, setPick } from "../../state/catalog";
import { ctxById, getEntry, updateEntry } from "../../state/chats";
import { useCatalog, useEntry, usePane } from "../../state/hooks";
import { getPane, paneAgent } from "../../state/panes";
import { useSignal } from "../../state/signals";
import { Icon } from "../Icon";
import { EffortBars, useEffort } from "./Effort";
import { Pop } from "./Pop";

/** The chip's label: what the agent says it runs, else the pick. */
export function useModelLabel(paneKey: number) {
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const running = useEntry(conv, (e) => e?.model?.name ?? null);
  const fixed = usePane(paneKey, (p) => p.fixedModel);
  const options = useCatalog((s) => s.models[agent]);
  useCatalog((s) => s.picks);
  const picked = pickedModel(agent);
  const option = options.find((o) => o.value === picked);
  return running ?? fixed ?? option?.chip ?? option?.name ?? t.common.defaultModel;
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

export function ModelMenu({ paneKey }: { paneKey: number }) {
  const [open, setOpen] = useState(false);
  const byEffort = useRef(false);
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const accountPick = usePane(paneKey, (p) => p.accountPick[agent]);
  const fixed = usePane(paneKey, (p) => p.fixedModel);
  const options = useCatalog((s) => s.models[agent]);
  const accounts = useCatalog((s) => s.accounts[agent]);
  useCatalog((s) => s.picks);
  const label = useModelLabel(paneKey);
  const effort = useEffort(paneKey);
  // On "Default" the agent's own level is what really runs, so the chip says that.
  const level = effort.opts.length ? (effort.realName ?? effort.label) : "";
  const tip = level ? `${label}\n${t.effort.label({ level })}` : label;
  const menu = useRef<HTMLDivElement>(null);

  const empty = options.length === 0 && accounts.length <= 1 && !level;
  const picked = { model: pickedModel(agent), account: accountPick ?? pickedAccount(getPane(paneKey), agent) };

  const toggle = (o: boolean) => {
    setOpen(o && !empty);
    if (o && agent === "claude") loadClaudeCatalog(picked.account); // a model that came out meanwhile
  };
  useSignal(paneKey, "openEffort", () => {
    byEffort.current = !!level && !open;
    toggle(!open);
  });

  const pickModel = (value: string) => {
    warnModelSwitch(paneKey, value);
    setPick("model", agent, value);
    // Until the agent confirms on the next message, show the pick, not the old one.
    updateEntry(conv, (e) => ({ ...e, model: null }));
    setOpen(false);
  };

  const section = (kind: "model" | "account", name: string, list: Option[], first = false) =>
    list.length ? (
      // biome-ignore lint/a11y/useSemanticElements: a named group of menu rows, not a form
      <div role="group" aria-label={name}>
        {!first && <div className="menu-sep" />}
        {list.map((o) => (
          <button
            key={`${kind}:${o.value}`}
            type="button"
            className="menu-item"
            data-kind={kind}
            aria-pressed={o.value === picked[kind]}
            data-tip={o.tip}
            onClick={() => {
              if (kind === "model") return pickModel(o.value);
              pickAccount(paneKey, agent, o.value);
              setOpen(false);
            }}
          >
            {kind === "account" && <Icon id="i-user" />}
            {/* One line, cut with an ellipsis: ACP model names can be long. */}
            <span className="mi-label" title={o.tip ? undefined : o.name}>
              {o.name}
              {o.desc && <small>{o.desc}</small>}
            </span>
            <Icon id="i-check" className="tick" />
          </button>
        ))}
      </div>
    ) : null;

  const current = options.filter((o) => !o.older);
  const older = options.filter((o) => o.older);
  const [old, setOld] = useState<boolean | null>(null);
  // Folded, unless the model in use is one of them.
  const showOld = old ?? older.some((o) => o.value === picked.model);
  return (
    <Pop
      paneKey={paneKey}
      open={open}
      setOpen={toggle}
      label={t.app.model}
      className="model-menu"
      align="start"
      // Opens on the model in use, like the folder menu.
      popup={{
        ref: menu,
        initialFocus: () => {
          // Ctrl+Shift+E goes straight to the bars.
          const at = byEffort.current ? ".effort-bars" : '[data-kind="model"][aria-pressed="true"]';
          byEffort.current = false;
          return menu.current?.querySelector<HTMLElement>(at) ?? true;
        },
      }}
      trigger={
        <button
          className="model-chip"
          type="button"
          id="model-chip"
          // Not `disabled`: the tooltip says why there is nothing to pick yet.
          aria-disabled={empty}
          // The text folds away in a narrow pane.
          aria-label={tip.replace("\n", ", ")}
          data-tip={empty ? t.app.modelsAfterFirst({ agent: AGENT_NAMES[agent] }) : tip}
        >
          <Icon id={`g-${agent}`} className="glyph" />
          <span id="model-name">
            {label}
            {level && (
              <span id="effort-name" className={cx(effort.ultra && "ultra")}>
                {" "}
                {level}
              </span>
            )}
          </span>
          <Icon id="i-chevron" className="chev" />
        </button>
      }
    >
      <div className="model-list">
        {fixed ? (
          <p className="tw:m-0 tw:px-2 tw:py-1 tw:text-muted">{t.app.fixedModel({ model: fixed })}</p>
        ) : (
          section("model", t.app.model, current, true)
        )}
        {!fixed && older.length > 0 && (
          <button className="menu-item" type="button" aria-expanded={showOld} onClick={() => setOld(!showOld)}>
            <span className="mi-label">{t.app.olderVersions}</span>
            <Icon id="i-chevron" className="chev" />
          </button>
        )}
        {!fixed && showOld && section("model", t.app.olderVersions, older, true)}
        {/* Only worth a section when there is a choice. */}
        {section(
          "account",
          t.app.account,
          accounts.length > 1 ? accounts.map((a) => ({ value: a.id, name: a.label })) : [],
        )}
        {accounts.length > 1 && (
          <button
            className="menu-item all-panes"
            type="button"
            onClick={() => {
              setOpen(false);
              pickAccountEverywhere(agent, picked.account);
            }}
          >
            {t.app.accountEverywhere}
          </button>
        )}
      </div>
      {level && <EffortBars {...effort} open={open} />}
    </Pop>
  );
}
