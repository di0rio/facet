// Chips: attachments in the tray (removable) and on a sent message (not), skills and "@" files.
import { useState } from "react";
import { cx, fmtSize, tokenFmt } from "../../lib/format";
import { t } from "../../lib/i18n";
import { MENTION_MAX } from "../../state/attach";
import type { FileChip } from "../../state/chats";
import { usePane } from "../../state/hooks";
import { setPane } from "../../state/panes";
import { signal } from "../../state/signals";
import { Lightbox } from "../Lightbox";

export function FileChips({ files, onRemove }: { files: FileChip[]; onRemove?: (i: number) => void }) {
  const [view, setView] = useState<{ src: string; name: string } | null>(null);
  return (
    <>
      {files.map((f, i) => {
        const image = f.kind === "image" && f.data;
        const src = image ? `data:${f.mime};base64,${f.data}` : "";
        // Clicking an image chip shows it big, to check it is the right one before sending.
        const open = () => image && setView({ src, name: f.name });
        const remove = onRemove && (
          <button
            className="chip-x"
            type="button"
            aria-label={t.app.removeItem({ name: f.name })}
            onClick={() => onRemove(i)}
          >
            ×
          </button>
        );
        const label = (
          <>
            {image && <img alt="" src={src} />}
            <span className="chip-name">{f.name}</span>
            <span className="chip-size">{fmtSize(f.size)}</span>
          </>
        );
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: chips hold no state, so an index key stays right when one is removed
          <div key={i} className={cx("chip", !image && "file")}>
            {/* The view and remove buttons sit side by side: a button inside a button is lost to
                screen readers and still takes a Tab stop. */}
            {image ? (
              <button className="chip-view" type="button" aria-label={t.app.viewImage({ name: f.name })} onClick={open}>
                {label}
              </button>
            ) : (
              label
            )}
            {remove}
          </div>
        );
      })}
      {view && <Lightbox src={view.src} name={view.name} onClose={() => setView(null)} />}
    </>
  );
}

export const SkillChip = ({ name, onRemove }: { name: string; onRemove?: () => void }) => (
  <div className="chip file skill">
    <span className="chip-name">/{name}</span>
    {onRemove && (
      <button className="chip-x" type="button" aria-label={t.app.removeItem({ name: `/${name}` })} onClick={onRemove}>
        ×
      </button>
    )}
  </div>
);

/** The composer's tray: picked skills, "@" files and attachments. */
export function Tray({ paneKey }: { paneKey: number }) {
  const skills = usePane(paneKey, (p) => p.skills);
  const mentions = usePane(paneKey, (p) => p.mentions);
  const attached = usePane(paneKey, (p) => p.attached);
  const refocus = () => signal(paneKey, "focusDraft");
  if (!skills.length && !mentions.length && !attached.length) return <div className="chips" id="chips" hidden />;
  return (
    <div className="chips" id="chips">
      {skills.map((name, i) => (
        <SkillChip
          key={name}
          name={name}
          onRemove={() => {
            setPane(paneKey, (p) => ({ skills: p.skills.filter((_, k) => k !== i) }));
            refocus();
          }}
        />
      ))}
      {mentions.map((mt, i) => (
        <div
          key={mt.path}
          className={cx("chip file mention", mt.big && "warn")}
          data-tip={mt.big ? t.mention.tooBig({ path: mt.path, kb: MENTION_MAX / 1024 }) : mt.path}
        >
          <span className="chip-at">@</span>
          <span className="chip-name">{mt.path.slice(mt.path.lastIndexOf("/") + 1)}</span>
          <span className="chip-size">
            {mt.big
              ? t.mention.tooBigShort({ size: fmtSize(mt.size) })
              : `~${tokenFmt.format(Math.ceil(mt.size / 4))} tokens`}
          </span>
          <button
            className="chip-x"
            type="button"
            aria-label={t.app.removeItem({ name: mt.path })}
            onClick={() => {
              setPane(paneKey, (p) => ({ mentions: p.mentions.filter((_, k) => k !== i) }));
              refocus();
            }}
          >
            ×
          </button>
        </div>
      ))}
      <FileChips
        files={attached}
        onRemove={(i) => {
          setPane(paneKey, (p) => ({ attached: p.attached.filter((_, k) => k !== i) }));
          refocus();
        }}
      />
    </div>
  );
}
