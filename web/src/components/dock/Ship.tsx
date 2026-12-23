// What comes after the commit, in the Changes tab: push, pull request and its CI checks
// (src/forge.rs). It never talks to a model; a failed check's log goes into the draft for the
// user to send.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "../../lib/api";
import { type Check, checkComment, countChecks, prDefaults } from "../../lib/checks";
import { focusIfLost } from "../../lib/focus";
import { t } from "../../lib/i18n";
import { setPane, uncover } from "../../state/panes";
import { signal } from "../../state/signals";
import { Icon } from "../Icon";

type Sync = { branch: string | null; remote: string | null; ahead: number; base: string | null; commits: string[] };
type Pr = {
  number: number;
  title: string;
  url: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  draft: boolean;
  checks: Check[];
};
type PrState = { available: boolean; pr: Pr | null };

// Checks move while they run; after that only someone else changes the pull request.
const POLL_RUNNING = 20_000;
const POLL_IDLE = 120_000;

const openUrl = (url: string) => void invoke("open_url", { url }).catch(() => {});

function PrForm({
  commits,
  busy,
  onCreate,
  onClose,
}: {
  commits: string[];
  busy: boolean;
  onCreate: (title: string, body: string, draft: boolean) => void;
  onClose: () => void;
}) {
  const [first] = useState(() => prDefaults(commits));
  const [title, setTitle] = useState(first.title);
  const [body, setBody] = useState(first.body);
  const [draft, setDraft] = useState(false);
  return (
    <form
      className="ship-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim() && !busy) onCreate(title, body, draft);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: opened by the click on "Create pull request"
        autoFocus
        value={title}
        placeholder={t.ship.title}
        aria-label={t.ship.title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <textarea
        rows={4}
        value={body}
        placeholder={t.ship.body}
        aria-label={t.ship.body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="ship-row">
        <label className="ship-draft">
          <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
          {t.ship.draft}
        </label>
        <button type="button" className="btn sm" onClick={onClose}>
          {t.common.cancel}
        </button>
        <button type="submit" className="btn sm primary" disabled={!title.trim() || busy}>
          {t.ship.create}
        </button>
      </div>
    </form>
  );
}

function Checks({
  dir,
  pr,
  paneKey,
  onError,
}: {
  dir: string;
  pr: Pr;
  paneKey: number;
  onError: (e: string | null) => void;
}) {
  const [reading, setReading] = useState<number | null>(null);
  if (!pr.checks.length) return null;
  const n = countChecks(pr.checks);
  const sum = [
    n.failed && t.ship.failed({ n: n.failed }),
    n.running && t.ship.running({ n: n.running }),
    n.passed && t.ship.passed({ n: n.passed }),
  ].filter(Boolean);
  const toDraft = (c: Check) => {
    if (c.job === null || reading !== null) return;
    setReading(c.job);
    onError(null);
    invoke<string>("ws_check_log", { dir, job: c.job })
      .then((log) => {
        const block = checkComment(c.name, log);
        setPane(paneKey, (p) => ({ draft: p.draft.trim() ? `${p.draft.trimEnd()}\n\n${block}` : block }));
        uncover(paneKey); // the log is in the message box
        requestAnimationFrame(() => {
          signal(paneKey, "focusDraft");
          signal(paneKey, "caretEnd");
        });
      })
      .catch((e) => onError(String(e)))
      .finally(() => setReading(null));
  };
  return (
    <>
      <div className="ship-sum" role="status">
        {sum.join(" · ")}
      </div>
      {pr.checks
        .filter((c) => c.state === "failed")
        .map((c) => (
          <div className="ship-row" key={`${c.name}${c.url}`}>
            <button type="button" className="ship-link ship-bad" onClick={() => openUrl(c.url)}>
              {c.name}
            </button>
            {/* `gh` only gives the log out once the whole run is over. */}
            {c.job !== null && !n.running && (
              <button type="button" className="btn sm" disabled={reading !== null} onClick={() => toDraft(c)}>
                {t.dock.addToMessage}
              </button>
            )}
          </div>
        ))}
    </>
  );
}

export function Ship({ dir, paneKey, stamp }: { dir: string; paneKey: number; stamp: number }) {
  const [sync, setSync] = useState<Sync | null>(null);
  const [state, setState] = useState<PrState | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept apart: it goes away by itself when `gh` answers again.
  const [askError, setAskError] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const readSync = useCallback(
    () =>
      invoke<Sync>("ws_sync", { dir })
        .then(setSync)
        .catch(() => setSync(null)),
    [dir],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after each burst of changes
  useEffect(() => void readSync(), [readSync, stamp]);

  const branch = sync?.branch ?? null;
  const remote = sync?.remote ?? null;
  const ahead = sync?.ahead ?? 0;
  // The pull request belongs to the branch: another branch must not show this one's meanwhile.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new branch starts over
  useEffect(() => {
    setState(null);
    setForm(false);
    setError(null);
    setAskError(null);
  }, [branch]);

  // Asked on a new branch, after a push (`ahead` moves, whoever pushed) and on a timer while the
  // tab is open: unlike the rest of the panel it goes to the network.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ahead` and `asked` only say when
  useEffect(() => {
    if (!branch || !remote) return;
    let live = true;
    let timer = 0;
    let asking = false;
    const ask = async () => {
      if (asking) return; // back on screen during a slow answer: that one is enough
      asking = true;
      let wait = POLL_IDLE;
      if (!document.hidden) {
        try {
          const s = await invoke<PrState>("ws_pr", { dir });
          if (!live) return;
          setState(s);
          setAskError(null);
          if (!s.available) return;
          if (s.pr?.checks.some((c) => c.state === "running")) wait = POLL_RUNNING;
        } catch (e) {
          if (!live) return;
          setAskError(String(e)); // `gh` not logged in, offline
        }
      }
      asking = false;
      timer = window.setTimeout(ask, wait);
    };
    ask();
    // Hidden, it only waits; back on screen it must not show what it knew minutes ago.
    const back = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      ask();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [dir, branch, remote, ahead, asked]);

  const run = (what: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    what
      .then(() => {
        setForm(false);
        setAsked((n) => n + 1);
      })
      .catch((e) => setError(String(e)))
      .finally(() => {
        setBusy(false);
        readSync();
      });
  };
  const closeForm = () => {
    setForm(false);
    focusIfLost(() => box.current?.querySelector("[data-create]"));
  };

  if (!sync || !branch || !remote) return null;
  const pr = state?.pr ?? null;
  const canCreate =
    !!state?.available && pr?.state !== "OPEN" && !!sync.base && branch !== sync.base && sync.commits.length > 0;
  const problem = error ?? askError;
  if (!ahead && !pr && !canCreate && !problem) return null;
  return (
    <div className="ship" ref={box}>
      {pr && (
        <div className="ship-row">
          <button type="button" className="ship-link" data-tip={pr.title} onClick={() => openUrl(pr.url)}>
            <Icon id="i-external" />
            <span className="ws-name">
              #{pr.number} {pr.title}
            </span>
          </button>
          {(pr.draft || pr.state !== "OPEN") && (
            <span className="ship-sum">
              {pr.state === "MERGED" ? t.ship.merged : pr.state === "CLOSED" ? t.ship.closed : t.ship.draft}
            </span>
          )}
        </div>
      )}
      {pr?.state === "OPEN" && <Checks dir={dir} pr={pr} paneKey={paneKey} onError={setError} />}
      {form && canCreate ? (
        <PrForm
          commits={sync.commits}
          busy={busy}
          onClose={closeForm}
          onCreate={(title, body, draft) => run(invoke("ws_pr_create", { dir, title, body, draft }))}
        />
      ) : (
        (ahead > 0 || canCreate) && (
          <div className="ship-row">
            {ahead > 0 && (
              <button
                type="button"
                className="btn sm"
                disabled={busy}
                data-tip={`${remote}/${branch}`}
                onClick={() => run(invoke("ws_push", { dir }))}
              >
                {t.ship.push({ n: ahead })}
              </button>
            )}
            {canCreate && (
              <button type="button" className="btn sm" data-create disabled={busy} onClick={() => setForm(true)}>
                {t.ship.newPr}
              </button>
            )}
          </div>
        )
      )}
      {problem && (
        <div className="ship-error" role="alert">
          {problem}
        </div>
      )}
    </div>
  );
}
