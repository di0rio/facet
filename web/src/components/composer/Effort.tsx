// The reasoning effort, at the foot of the model menu: one bar per level (Claude's, or the ones an ACP
// agent lists), each taller than the last and filled up to the one in use.
import { type PointerEvent, useRef, useState } from "react";
import { cx } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { effortName, pickedEffort, setPick } from "../../state/catalog";
import { updateEntry } from "../../state/chats";
import { useCatalog, useEntry, usePane } from "../../state/hooks";
import { paneAgent } from "../../state/panes";
import { Icon } from "../Icon";
import { Decoded, UltraSpectrum } from "./Ultra";

/** The pane's effort: the stops its agent offers, the one in use and how to change it. */
export function useEffort(paneKey: number) {
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const opts = useCatalog((s) => s.efforts[agent]);
  const offer = useCatalog((s) => s.offerEffort[agent]);
  useCatalog((s) => s.picks);
  const running = useEntry(conv, (e) => e?.effortReal ?? null);
  const real = running ?? offer ?? null;
  const picked = pickedEffort(agent);

  // Where the slider sits: the pick, else what the agent says it runs (ACP agents list no
  // "default" stop), else the first stop (Claude's "Default").
  const want = picked || real || "";
  const found = opts.findIndex((o) => o.value === want);
  const i =
    found >= 0
      ? found
      : Math.max(
          0,
          opts.findIndex((o) => o.value === ""),
        );
  const label = opts[i] ? effortName(opts[i]) : "";
  // On "Default" the agent's own level is what really runs, so the pill says that.
  const realName =
    opts[i]?.value === "" && real
      ? effortName(opts.find((o) => o.value === real) ?? { value: real, name: real })
      : null;
  // A saved level the agent no longer lists already shows as the default: nothing to reset.
  const resettable = opts.some((o) => o.value === "") && opts.some((o) => o.value !== "" && o.value === picked);

  const setIndex = (n: number) => {
    const o = opts[n];
    if (!o || n === i) return;
    setPick("effort", agent, o.value);
    // Until the agent confirms on the next message, show the pick, not the old one.
    updateEntry(conv, (e) => ({ ...e, effortReal: null }));
  };

  return { opts, i, label, real, realName, resettable, setIndex, ultra: opts[i]?.value === "max" };
}

export function EffortBars(props: ReturnType<typeof useEffort> & { open: boolean }) {
  const { opts, i, label, real, realName, resettable, setIndex, ultra } = props;
  // How many times the top level was reached; opened again on it, the control is only alive.
  const [burst, setBurst] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  // "Default" is no level: it is a word beside the bars, which then show, dimmed, what the agent runs.
  const levels = opts.filter((o) => o.value !== "");
  const byDefault = opts[i]?.value === "";
  const at = levels.findIndex((o) => o.value === (byDefault ? real : opts[i]?.value));
  const last = levels.length - 1;
  const set = (n: number) => {
    const level = levels[Math.min(last, Math.max(0, n))];
    // Once, on arriving: a drag held at the end does not set it off again.
    if (level.value === "max" && !ultra) setBurst((b) => b + 1);
    setIndex(opts.indexOf(level));
  };
  const under = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    return r ? Math.floor(((clientX - r.left) / r.width) * levels.length) : at;
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) set(under(e.clientX));
  };
  return (
    <div className={cx("effort", ultra && "ultra")}>
      <UltraSpectrum on={props.open && ultra} burst={burst} />
      <div className="effort-head">
        <span>{t.effort.title}</span>
        <strong>{ultra ? <Decoded text={label} burst={burst} /> : realName ? `${label} (${realName})` : label}</strong>
        {resettable && (
          <button
            className="icon-btn"
            type="button"
            aria-label={m("Back to default")}
            data-tip={m("Back to default")}
            onClick={() => {
              setIndex(opts.findIndex((o) => o.value === ""));
              track.current?.focus({ preventScroll: true });
            }}
          >
            <Icon id="i-undo" />
          </button>
        )}
      </div>
      <div
        className="effort-bars"
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={m("Reasoning effort")}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={Math.max(0, at)}
        aria-valuetext={label}
        data-default={byDefault || undefined}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.focus({ preventScroll: true });
          set(under(e.clientX));
        }}
        onPointerMove={move}
        onKeyDown={(e) => {
          const next = (
            { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: last } as Record<
              string,
              number
            >
          )[e.key];
          if (next === undefined) return;
          e.preventDefault();
          set(next);
        }}
      >
        {levels.map((o, k) => (
          <i key={o.value} data-on={k <= at || undefined} data-tip={k === at ? undefined : effortName(o)}>
            <b style={{ height: `${6 + (12 * k) / Math.max(1, last)}px` }} />
          </i>
        ))}
      </div>
    </div>
  );
}
