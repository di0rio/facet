// The question before Código opens a folder: what it would run, in plain words. A modal
// <dialog>, so the browser handles focus and Esc (which answers no).
import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { wrapTab } from "../lib/focus";
import { t } from "../lib/i18n";
import { answerTrust, type Review, trustAsk } from "../state/trust";

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="tw:mt-3">
      <div className="tw:mb-1 tw:text-[12px] tw:font-medium tw:text-fg-2">{title}</div>
      <pre className="tw:m-0 tw:max-h-32 tw:overflow-auto tw:whitespace-pre-wrap tw:break-all tw:rounded-lg tw:border tw:border-border tw:bg-hover tw:px-2.5 tw:py-2 tw:font-mono tw:text-[11.5px] tw:text-fg">
        {items.join("\n")}
      </pre>
    </div>
  );
}

function Question({ project, review: r }: { project: string; review: Review }) {
  const none = !r.hooks.length && !r.allow.length && !r.script && !r.files.length;
  return (
    <>
      <div className="tw:text-[15px] tw:font-medium">{t.code.trustTitle}</div>
      <div className="tw:mt-1 tw:break-all tw:text-[12px] tw:text-fg-3">{project}</div>
      <p className="tw:mb-0 tw:mt-3 tw:text-[12.5px] tw:leading-relaxed tw:text-fg-2">{t.code.trustBody}</p>
      <div className="tw:max-h-[50vh] tw:overflow-auto">
        <List title={t.code.trustHooks} items={r.hooks.map((h) => `${h.event}: ${h.command}`)} />
        <List title={t.code.trustAllow} items={r.allow} />
        <List title={t.code.trustScript} items={r.script ? r.script.split("\n") : []} />
        <List title={t.code.trustFiles} items={r.files} />
        {none && <p className="tw:text-[12px] tw:text-fg-3">{t.code.trustNone}</p>}
      </div>
      <div className="tw:mt-4 tw:flex tw:justify-end tw:gap-2">
        <button className="btn" type="button" onClick={() => answerTrust(false)}>
          {t.common.cancel}
        </button>
        <button className="btn primary" type="button" onClick={() => answerTrust(true)}>
          {t.code.trustYes}
        </button>
      </div>
    </>
  );
}

export function TrustDialog() {
  const ask = useStore(trustAsk, (s) => s.ask);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current;
    if (ask && d && !d.open) d.showModal();
    if (!ask && d?.open) d.close();
  }, [ask]);
  // The element stays when there is no question: close() is what gives the focus back.
  return (
    <dialog
      ref={box}
      className="tw:m-auto tw:w-[min(520px,92vw)] tw:rounded-2xl tw:border tw:border-border tw:bg-card tw:p-5 tw:text-fg"
      aria-label={t.code.trustTitle}
      onKeyDown={wrapTab}
      onCancel={(e) => {
        e.preventDefault();
        answerTrust(false);
      }}
    >
      {ask && <Question project={ask.project} review={ask.review} />}
    </dialog>
  );
}
