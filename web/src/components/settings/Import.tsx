// Settings > Import chats: conversations the user had in Claude Code or Codex come into the history
// (src/import.rs). They continue in their original folder, where they left off.
import { useRef, useState } from "react";
import { invoke } from "../../lib/api";
import { focusIfLost } from "../../lib/focus";
import { LOCALE_TAG, t } from "../../lib/i18n";
import { toast } from "../../state/ui";

type Found = { session: string; title: string; cwd?: string | null; updated: number; imported: boolean };

const folder = (p?: string | null) => (p ? p.split(/[\\/]/).filter(Boolean).pop() : t.importer.noFolder);
const day = (ms: number) =>
  new Date(ms).toLocaleDateString(LOCALE_TAG, { day: "numeric", month: "short", year: "numeric" });

export function Import() {
  const [agent, setAgent] = useState<"claude" | "codex">("claude");
  const [list, setList] = useState<Found[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [running, setRunning] = useState(false);
  const find = useRef<HTMLButtonElement>(null);

  const load = async (which = agent) => {
    setLoading(true);
    if (which !== agent) setList([]); // the other agent's chats must not stay under this tab
    setPicked(new Set());
    try {
      setList(await invoke<Found[]>("import_list", { agent: which }));
    } catch (e) {
      setList([]);
      toast(String(e));
    }
    setLoading(false);
  };

  const run = async () => {
    if (!picked.size) return;
    setRunning(true);
    try {
      const n = await invoke<number>("import_run", { agent, sessions: [...picked] });
      toast(t.importer.done({ n }));
      focusIfLost(() => find.current); // the list, and the button in it, reload
      await load();
    } catch (e) {
      toast(String(e));
    }
    setRunning(false);
  };

  const shown = (list ?? []).filter((c) => !q || `${c.title} ${c.cwd ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const n = picked.size;
  return (
    <>
      <div className="s-row imp-head">
        <div className="mini-tabs" role="tablist">
          {(
            [
              ["claude", "Claude Code"],
              ["codex", "Codex"],
            ] as const
          ).map(([id, name]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={agent === id}
              onClick={() => {
                if (agent === id) return;
                setAgent(id);
                if (list) load(id);
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <button ref={find} className="btn sm" type="button" aria-disabled={loading} onClick={() => !loading && load()}>
          {list ? t.importer.refresh : t.importer.find}
        </button>
      </div>
      {!loading && list && !list.length && <p className="s-row imp-empty">{t.importer.none}</p>}
      {/* The same frame while searching and with the results: they fill it instead of pushing it open. */}
      {(loading || (list && list.length > 0)) && (
        <>
          <input
            className="imp-q"
            type="text"
            placeholder={t.importer.filter}
            aria-label={t.importer.filter}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="imp-list" aria-busy={loading}>
            {loading && !list?.length && <p className="imp-empty">{t.importer.searching}</p>}
            {shown.map((c) => (
              <label className="imp-row" key={c.session}>
                <input
                  type="checkbox"
                  disabled={c.imported}
                  checked={c.imported || picked.has(c.session)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(c.session);
                    else next.delete(c.session);
                    setPicked(next);
                  }}
                />
                <span className="imp-text">
                  <span className="imp-title">{c.title}</span>
                  <span
                    className="imp-meta"
                    data-tip={c.cwd ?? undefined}
                  >{`${folder(c.cwd)} · ${day(c.updated)}`}</span>
                </span>
                {c.imported && <span className="pill">{t.importer.inFacet}</span>}
              </label>
            ))}
          </div>
          <div className="s-row imp-foot">
            <span className="s-sub">{t.importer.selected({ n })}</span>
            <span className="imp-actions">
              <button
                className="btn sm link"
                type="button"
                onClick={() => {
                  const open = shown.filter((c) => !c.imported);
                  const every = open.every((c) => picked.has(c.session));
                  const next = new Set(picked);
                  for (const c of open) every ? next.delete(c.session) : next.add(c.session);
                  setPicked(next);
                }}
              >
                {t.importer.selectAll}
              </button>
              <button
                className="btn sm primary"
                type="button"
                aria-disabled={!n || running}
                onClick={() => !running && run()}
              >
                {running ? t.importer.importing : t.importer.import({ n })}
              </button>
            </span>
          </div>
        </>
      )}
    </>
  );
}
