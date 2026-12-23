// What Claude may do in Code mode without asking: the choice of Settings > Permissions, at hand, and
// Plan, which belongs to one chat. Changed mid-chat it holds from the next message on.
import { useRef, useState } from "react";
import { cx } from "../../lib/format";
import { t } from "../../lib/i18n";
import { type Permission, permissionPick, setPermission, setPlanning } from "../../state/actions";
import { useCatalog, usePane } from "../../state/hooks";
import { useSignal } from "../../state/signals";
import { Icon } from "../Icon";
import { Pop } from "./Pop";

const MODES = ["ask", "edits", "auto", "plan"] as const;

/** `making`: a bot runs with nobody there to approve a plan, so it is not offered one. */
export function PermMenu({ paneKey, making }: { paneKey: number; making: boolean }) {
  const [open, setOpen] = useState(false);
  const planning = usePane(paneKey, (p) => p.planning);
  useCatalog((s) => s.picks);
  const menu = useRef<HTMLDivElement>(null);
  const mode = planning ? "plan" : permissionPick();
  useSignal(paneKey, "openModes", () => setOpen((o) => !o));

  const pick = (v: Permission | "plan") => {
    if (v !== "plan") setPermission(v);
    setPlanning(paneKey, v === "plan");
    setOpen(false);
  };
  return (
    <Pop
      paneKey={paneKey}
      open={open}
      setOpen={setOpen}
      label={t.modes.title}
      className="model-menu perm-menu"
      align="start"
      popup={{
        ref: menu,
        initialFocus: () => menu.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? true,
      }}
      trigger={
        <button
          className={cx("model-chip perm-chip", planning && "planning")}
          type="button"
          aria-label={t.modes.label({ name: t.modes[mode] })}
          data-tip={t.modes.label({ name: t.modes[mode] })}
        >
          <Icon id={`i-${mode}`} />
          <span className="lbl">{t.modes[mode]}</span>
          <Icon id="i-chevron" className="chev" />
        </button>
      }
    >
      <div className="model-list">
        {MODES.filter((v) => v !== "plan" || !making).map((v) => (
          <button key={v} type="button" className="menu-item" aria-pressed={v === mode} onClick={() => pick(v)}>
            <Icon id={`i-${v}`} />
            <span className="mi-label">
              {t.modes[v]}
              <small>{t.modes[`${v}Desc`]}</small>
            </span>
            <Icon id="i-check" className="tick" />
          </button>
        ))}
      </div>
    </Pop>
  );
}
