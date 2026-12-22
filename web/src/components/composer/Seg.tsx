// Segmented radio group with a sliding thumb (agent and mode switches). The thumb only gets its
// transition after the first placement (`.ready`), or it would slide in from 0 at launch; the
// position is measured after the fonts load, or the width comes out with the fallback font.
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from "react";

// `name` is the accessible name when the label is only an icon.
export type SegItem = { value: string; label: ReactNode; name?: string; tip?: string; status?: string };

export function Seg(props: {
  id: string;
  label: string;
  className?: string;
  items: SegItem[];
  value: string;
  onPick: (value: string) => void;
}) {
  const { id, label, className, items, value, onPick } = props;
  const seg = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const width = useRef(0);

  useLayoutEffect(() => {
    const el = seg.current;
    const th = thumb.current;
    if (!el || !th) return;
    const place = () => {
      const active = el.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!active) return;
      th.style.width = `${active.offsetWidth}px`;
      th.style.translate = `${active.offsetLeft}px 0`;
    };
    // The spring must not chase a window being resized, nor slide from 0 when the switch shows
    // again: place it without the slide, and turn the slide back on two frames later.
    let gen = 0;
    const snap = () => {
      const mine = ++gen;
      el.classList.remove("ready");
      place();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (mine === gen) el.classList.add("ready");
        }),
      );
    };
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth === width.current) return;
      width.current = el.offsetWidth;
      snap();
    });
    document.fonts.ready.then(() => {
      if (!el.isConnected) return;
      place();
      ro.observe(el);
    });
    return () => ro.disconnect();
  }, []);

  // A new pick slides; the observer above handles size changes, but for the one the pick itself makes
  // (only the agent picked shows its name).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the thumb moves when the pick does
  useLayoutEffect(() => {
    const el = seg.current;
    const active = el?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!el || !active || !thumb.current) return;
    if (el.classList.contains("ready")) width.current = el.offsetWidth;
    thumb.current.style.width = `${active.offsetWidth}px`;
    thumb.current.style.translate = `${active.offsetLeft}px 0`;
  }, [value]);

  // Radio-group keys: arrows move and select, wrapping around.
  const onKey = (e: KeyboardEvent) => {
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key];
    if (!step) return;
    e.preventDefault();
    const i = items.findIndex((it) => it.value === value);
    const next = items[(i + step + items.length) % items.length];
    onPick(next.value);
    seg.current?.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus();
  };

  return (
    <div
      className={`seg${className ? ` ${className}` : ""}`}
      role="radiogroup"
      aria-label={label}
      id={id}
      ref={seg}
      onKeyDown={onKey}
    >
      <span className="seg-thumb" aria-hidden="true" ref={thumb} />
      {items.map((it) => (
        // biome-ignore lint/a11y/useSemanticElements: a styled radio, as in the original markup
        <button
          key={it.value}
          role="radio"
          type="button"
          aria-checked={it.value === value}
          tabIndex={it.value === value ? 0 : -1} // roving: arrows move inside the group
          data-value={it.value}
          data-agent={id === "agents" ? it.value : undefined}
          data-mode={id === "mode" ? it.value : undefined}
          data-status={it.status || undefined}
          data-tip={it.tip}
          aria-label={it.name}
          onClick={() => onPick(it.value)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}
