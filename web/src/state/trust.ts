// Código runs a folder's own config (hooks, setup script, agent settings) with no prompt of
// the CLIs' own, so Facet asks once per folder, like Claude Code's interactive trust dialog.
// The rule is enforced in src/setup.rs; this is only the question.
import { createStore } from "zustand/vanilla";
import { invoke } from "../lib/api";

/** What `send` fails with for a folder that is not trusted (src/setup.rs), then `:` and the folder. */
export const UNTRUSTED = "facet:untrusted-project:";

export type Review = {
  trusted: boolean;
  hooks: { event: string; command: string }[];
  allow: string[];
  script: string;
  files: string[];
};

export const trustAsk = createStore<{ ask: { project: string; review: Review } | null }>(() => ({ ask: null }));
let answer: ((ok: boolean) => void) | null = null;

/** True when the folder is trusted, asking the user first if it is not. */
export async function ensureTrust(project: string): Promise<boolean> {
  const review = await invoke<Review>("project_review", { project });
  if (review.trusted) return true;
  answer?.(false); // a second question replaces the first
  return new Promise((resolve) => {
    answer = resolve;
    trustAsk.setState({ ask: { project, review } });
  });
}

export async function answerTrust(ok: boolean) {
  const ask = trustAsk.getState().ask;
  if (!ask) return;
  if (ok) {
    try {
      await invoke("project_trust", { project: ask.project });
    } catch {
      ok = false;
    }
  }
  trustAsk.setState({ ask: null });
  answer?.(ok);
  answer = null;
}
