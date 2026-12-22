// A pull request's CI checks (src/forge.rs), as the Changes tab shows them.
export type Check = { name: string; state: "passed" | "failed" | "running"; url: string; job: number | null };

export function countChecks(checks: Check[]) {
  const n = { passed: 0, failed: 0, running: 0 };
  for (const c of checks) n[c.state]++;
  return n;
}

/** What a failed check adds to the message for the agent. The fence has four ticks: a log may
 * print three. */
export function checkComment(name: string, log: string) {
  return `The CI check \`${name}\` failed. The end of its log:\n\n\`\`\`\`\n${log}\n\`\`\`\``;
}

/** One commit is the pull request's own description; several are listed. */
export function prDefaults(commits: string[]) {
  return { title: commits[0] ?? "", body: commits.length > 1 ? commits.map((c) => `- ${c}`).join("\n") : "" };
}
