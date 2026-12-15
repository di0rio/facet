// Messages typed while the agent is still answering wait here and go out when it ends, like
// Claude Code's queue. Arrow up pulls them back into the draft to edit.
import { m, t } from "../../lib/i18n";
import { editQueue, sendNow } from "../../state/actions";
import { useEntry, usePane } from "../../state/hooks";
import { signal } from "../../state/signals";

export function Queue({ paneKey }: { paneKey: number }) {
  const conv = usePane(paneKey, (p) => p.conv);
  const queue = useEntry(conv, (e) => e?.queue);
  if (!queue?.length) return <div className="queue" id="queue" hidden />;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of queued texts, not a form
    <div className="queue" id="queue" role="group" aria-label={m("Queued messages")}>
      {queue.map((text, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: queue rows hold no state, so an index key stays right when one is removed
        <div key={i} className="queued-item">
          {text}
        </div>
      ))}
      <div className="queue-hint">
        <button className="btn sm link" type="button" data-tip={t.app.queueEditTip} onClick={() => editQueue(paneKey)}>
          {t.common.edit}
        </button>
        <button
          className="btn sm queue-now"
          type="button"
          data-tip={t.app.sendNowTip}
          onClick={() => {
            sendNow(paneKey);
            signal(paneKey, "focusDraft"); // the row leaves with the queue
          }}
        >
          {t.app.sendNow}
        </button>
      </div>
    </div>
  );
}
