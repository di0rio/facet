// The effort pill next to the model chip, and its slider: discrete stops (Claude's levels, or the
// thought levels an ACP agent lists), a track that fills as the level goes up.
import { type CSSProperties, type PointerEvent, useEffect, useLayoutEffect, useRef } from "react";
import { cx, reduceMotion } from "../../lib/format";
import { m, t } from "../../lib/i18n";
import { placeMenu } from "../../lib/place";
import { useDismiss } from "../../lib/useDismiss";
import { effortName, pickedEffort, setPick } from "../../state/catalog";
import { updateEntry } from "../../state/chats";
import { useCatalog, useEntry, usePane } from "../../state/hooks";
import { paneAgent } from "../../state/panes";
import { signal } from "../../state/signals";
import { Icon } from "../Icon";

const KNOB = 24; // px, keep in sync with .effort-knob: stops run between the knob's centers

export function EffortMenu({
  paneKey,
  open,
  setOpen,
  modelLabel,
  openModels,
}: {
  paneKey: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  modelLabel: string;
  openModels: () => void;
}) {
  const agent = usePane(paneKey, paneAgent);
  const conv = usePane(paneKey, (p) => p.conv);
  const opts = useCatalog((s) => s.efforts[agent]);
  const offer = useCatalog((s) => s.offerEffort[agent]);
  useCatalog((s) => s.picks);
  const running = useEntry(conv, (e) => e?.effortReal ?? null);
  const real = running ?? offer ?? null;
  const picked = pickedEffort(agent);

  const wrap = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const refs = useRef([wrap]).current;
  useDismiss(open, (byKey) => {
    setOpen(false);
    if (byKey) chip.current?.focus();
  }, refs);

  // Where the slider sits: the pick, else what the agent says it runs (ACP agents list no
  // "default" stop), else the first stop (Claude's "Default").
  const want = picked || real || "";
  const found = opts.findIndex((o) => o.value === want);
  const i = found >= 0 ? found : Math.max(0, opts.findIndex((o) => o.value === ""));
  const label = opts[i] ? effortName(opts[i]) : "";
  // On "Default" the agent's own level is what really runs, so the pill says that.
  const realName =
    picked === "" && real ? effortName(opts.find((o) => o.value === real) ?? { value: real, name: real }) : null;
  const shown = realName ?? label;
  // Ultracode (Claude's `max`) turns purple: pill, slider and the composer rim.
  const ultra = opts.length > 0 && (realName ? real : opts[i]?.value) === "max";
  // A saved level the agent no longer lists already shows as the default: nothing to reset.
  const resettable = opts.some((o) => o.value === "") && opts.some((o) => o.value !== "" && o.value === picked);

  useEffect(() => {
    signal(paneKey, "ultra", ultra);
  }, [paneKey, ultra]);
  useEffect(() => {
    if (!opts.length) setOpen(false);
  }, [opts.length, setOpen]);

  useLayoutEffect(() => {
    if (!open || !menu.current || !wrap.current) return;
    placeMenu(menu.current, wrap.current, chip.current, 200);
    track.current?.focus({ preventScroll: true });
  }, [open]);

  // Only on the user's own pick, never when a saved Ultracode is restored at launch.
  const ultraEnter = () => {
    if (reduceMotion()) return;
    for (const el of [menu.current, chip.current]) {
      if (!el) continue;
      el.classList.remove("ultra-enter");
      void el.offsetWidth; // restart if the previous one is still playing
      el.classList.add("ultra-enter");
      setTimeout(() => el.classList.remove("ultra-enter"), 700);
    }
    signal(paneKey, "pulse");
  };

  const setIndex = (n: number) => {
    const o = opts[n];
    if (!o || n === i) return;
    setPick("effort", agent, o.value);
    // Until the agent confirms on the next message, show the pick, not the old one.
    updateEntry(conv, (e) => ({ ...e, effortReal: null }));
    if (o.value === "max") ultraEnter();
  };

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

  if (!opts.length) return null;
  const last = opts.length - 1;
  return (
    <div className="model-wrap" id="effort-wrap" ref={wrap}>
      <button
        className={cx("model-chip effort-chip", ultra && "ultra")}
        type="button"
        ref={chip}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tip={t.effort.label({ level: shown })}
        onClick={() => setOpen(!open)}
      >
        <Icon id="i-effort" className="glyph" />
        <span id="effort-name">{shown}</span>
      </button>
      <div
        className={cx("menu glass effort-menu", ultra && "ultra")}
        ref={menu}
        role="dialog"
        aria-label={m("Reasoning effort")}
        data-open={open ? "" : undefined}
      >
        <button
          className="icon-btn effort-reset"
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
        <div className="effort-head">
          <b id="effort-value">{realName ? `${label} (${realName})` : label}</b>
          {/* The model line under the level opens the model menu, like the reference picker. */}
          <button
            className="effort-model"
            type="button"
            aria-label={m("Switch model")}
            onClick={() => {
              setOpen(false);
              openModels();
            }}
          >
            <span>{modelLabel}</span>
            <Icon id="i-chevron" className="chev" />
          </button>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a custom slider with discrete stops */}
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
    </div>
  );
}
