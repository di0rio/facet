// The reasoning effort, inside the model menu: discrete stops (Claude's levels, or the thought levels
// an ACP agent lists) on a track that fills as the level goes up.
import { type CSSProperties, type PointerEvent, useRef } from "react";
import { m } from "../../lib/i18n";
import { effortName, pickedEffort, setPick } from "../../state/catalog";
import { updateEntry } from "../../state/chats";
import { useCatalog, useEntry, usePane } from "../../state/hooks";
import { paneAgent } from "../../state/panes";
import { Icon } from "../Icon";

const KNOB = 24; // px, keep in sync with .effort-knob: stops run between the knob's centers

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
    picked === "" && real ? effortName(opts.find((o) => o.value === real) ?? { value: real, name: real }) : null;
  // A saved level the agent no longer lists already shows as the default: nothing to reset.
  const resettable = opts.some((o) => o.value === "") && opts.some((o) => o.value !== "" && o.value === picked);

  const setIndex = (n: number) => {
    const o = opts[n];
    if (!o || n === i) return;
    setPick("effort", agent, o.value);
    // Until the agent confirms on the next message, show the pick, not the old one.
    updateEntry(conv, (e) => ({ ...e, effortReal: null }));
  };

  return { opts, i, label, realName, resettable, setIndex };
}

export function EffortSlider({ opts, i, label, realName, resettable, setIndex }: ReturnType<typeof useEffort>) {
  const track = useRef<HTMLDivElement>(null);
  const stopAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return i;
    const f = Math.min(1, Math.max(0, (clientX - r.left - KNOB / 2) / (r.width - KNOB)));
    return Math.round(f * (opts.length - 1));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.classList.add("dragging");
    e.currentTarget.focus({ preventScroll: true });
    setIndex(stopAt(e.clientX));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) setIndex(stopAt(e.clientX));
  };
  const end = (e: PointerEvent<HTMLDivElement>) => e.currentTarget.classList.remove("dragging");

  const last = opts.length - 1;
  return (
    <div className="effort">
      <div className="effort-head">
        <Icon id="i-effort" />
        <span>{realName ? `${label} (${realName})` : label}</span>
        <button
          className="icon-btn"
          type="button"
          hidden={!resettable}
          aria-label={m("Back to default")}
          data-tip={m("Back to default")}
          onClick={() => {
            setIndex(opts.findIndex((o) => o.value === ""));
            track.current?.focus({ preventScroll: true });
          }}
        >
          <Icon id="i-undo" />
        </button>
      </div>
      <div
        className="effort-track"
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={m("Reasoning effort")}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={i}
        aria-valuetext={label}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(e) => {
          const next = (
            { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: last } as Record<
              string,
              number
            >
          )[e.key];
          if (next === undefined) return;
          e.preventDefault();
          setIndex(Math.min(last, Math.max(0, next)));
        }}
        style={{ "--t": String(i / Math.max(1, last)) } as CSSProperties}
      >
        <div className="effort-rail">
          <div className="effort-fill" />
        </div>
        <div className="effort-stops" aria-hidden="true">
          {opts.map((o, k) => (
            <i key={o.value} style={{ "--k": String(k / Math.max(1, last)) } as CSSProperties} />
          ))}
        </div>
        <i className="effort-knob" aria-hidden="true" />
      </div>
    </div>
  );
}
