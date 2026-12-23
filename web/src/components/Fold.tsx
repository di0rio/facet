// A sidebar section that folds to its header and remembers it; a view preference only.
import { type ReactNode, useState } from "react";
import { cx } from "../lib/format";
import { prefs } from "../lib/storage";
import { Icon } from "./Icon";

const KEY = "facet.folds";

export function Fold(props: {
  id: string;
  name: string;
  count: number;
  icon?: string;
  /** What is going on inside, shown on the header while it is folded. */
  state?: string;
  /** The chat on screen is never hidden in a folded group, or it looks like it vanished. */
  held?: boolean;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [folded, setFolded] = useState(() => prefs.json<string[]>(KEY, []).includes(props.id));
  const open = !folded || !!props.held;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of rows
    <div className={cx("fold", !open && "folded", props.className)} role="group" aria-label={props.name}>
      <div className="fold-head" data-state={open ? undefined : props.state}>
        <button
          className="fold-toggle"
          type="button"
          aria-expanded={open}
          disabled={!props.count || props.held}
          onClick={() => {
            const rest = prefs.json<string[]>(KEY, []).filter((x) => x !== props.id);
            prefs.set(KEY, JSON.stringify(folded ? rest : [...rest, props.id]));
            setFolded(!folded);
          }}
        >
          {props.icon && <Icon id={props.icon} className="glyph" />}
          <span className="fold-name">{props.name}</span>
          {!open && <span className="fold-count">{props.count}</span>}
          {props.count > 0 && <Icon id="i-chevron" className="chev" />}
          <i className="conv-dot" aria-hidden="true" />
        </button>
        {props.action}
      </div>
      {open && props.children}
    </div>
  );
}
