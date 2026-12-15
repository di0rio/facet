// Every app action in one searchable list (Ctrl+Shift+P). It opens and closes without motion:
// it comes from the keyboard, many times a day.
import { useEffect, useMemo, useRef, useState } from "react";
import { type Command, filterCommands } from "../lib/commands";
import { wrapTab } from "../lib/focus";
import { composing } from "../lib/format";
import { t } from "../lib/i18n";
import { useUi } from "../state/hooks";
import { ui } from "../state/ui";

export type { Command };

export function CommandPalette({ commands }: { commands: () => Command[] }) {
  const open = useUi((s) => s.paletteOpen);
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  // Built when it opens: which commands apply depends on the focused pane at that moment.
  const all = useMemo(() => (open ? commands() : []), [open, commands]);
  const shown = filterCommands(all, query);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setQuery("");
      setAt(0);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    dialog.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    ui.setState({ paletteOpen: false });
    // After the dialog gives the focus back, so a command that focuses something keeps it.
    requestAnimationFrame(c.run);
  };

  return (
    // A click on the backdrop closes it; Esc already does from the keyboard
    <dialog
      ref={dialog}
      className="palette"
      aria-label={t.palette.label}
      onKeyDown={wrapTab}
      onClose={() => ui.setState({ paletteOpen: false })}
      onClick={(e) => e.target === dialog.current && ui.setState({ paletteOpen: false })}
    >
      <input
        className="palette-input"
        autoFocus
        value={query}
        placeholder={t.palette.placeholder}
        aria-label={t.palette.placeholder}
        aria-controls="palette-list"
        aria-activedescendant={shown.length ? `palette-${at}` : undefined}
        role="combobox"
        aria-expanded="true"
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!shown.length) return;
            const step = e.key === "ArrowDown" ? 1 : -1;
            setAt((i) => (i + step + shown.length) % shown.length);
          } else if (e.key === "Enter" && !composing(e)) {
            e.preventDefault();
            run(shown[at]);
          }
        }}
      />
      <div className="palette-list" id="palette-list" role="listbox" aria-label={t.palette.label}>
        {shown.length ? (
          shown.map((c, i) => (
            <div
              key={c.id}
              id={`palette-${i}`}
              data-i={i}
              role="option"
              tabIndex={-1}
              aria-selected={i === at}
              className="palette-item"
              onPointerMove={() => i !== at && setAt(i)}
              onClick={() => run(c)}
              onKeyDown={() => {}}
            >
              <span>{c.label}</span>
              {c.keys && <kbd>{c.keys}</kbd>}
            </div>
          ))
        ) : (
          <div className="palette-empty">{t.palette.none}</div>
        )}
      </div>
    </dialog>
  );
}
