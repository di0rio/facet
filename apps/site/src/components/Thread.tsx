"use client";

import { Check, FileText, LoaderCircle, type LucideIcon, Pencil, SquareTerminal } from "lucide-react";
import { type ReactNode, useState } from "react";
import { t } from "@/i18n/generated";
import type { Agent } from "@/lib/agents";

/** A sample chat per agent, drawn with the app's pieces: the question, tool rows, a permission, a reply. */
export function Thread({ agent }: { agent: Agent }) {
  const m = t.components.mock;
  const s = t.components.sample;
  const [answer, setAnswer] = useState<"allowed" | "denied" | null>(null);
  const chats: Record<Agent, ReactNode> = {
    claude: (
      <>
        <Ask>{s.claudeAsk}</Ask>
        <Tool icon={FileText}>Read src/parse.ts</Tool>
        {answer ? (
          <Tool icon={Pencil}>
            {answer === "allowed" ? m.allowed({ title: "src/parse.ts" }) : m.denied({ title: "src/parse.ts" })}
          </Tool>
        ) : (
          <div className="rounded-lg border border-line px-3 py-2.5">
            <p className="flex items-center gap-2 font-mono text-xs">
              <Pencil className="size-3.5 text-primary" /> Edit src/parse.ts
            </p>
            <div className="mt-2.5 flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAnswer("allowed")}
                className="press rounded bg-fg px-2.5 py-1 font-medium text-bg"
              >
                {m.allow}
              </button>
              <button type="button" onClick={() => setAnswer("denied")} className="press rounded bg-fill px-2.5 py-1">
                {m.deny}
              </button>
            </div>
          </div>
        )}
      </>
    ),
    codex: (
      <>
        <Ask>{s.codexAsk}</Ask>
        <Tool icon={FileText}>Read src/parse.ts</Tool>
        <Tool icon={Pencil}>Edit src/parse.test.ts</Tool>
        <Tool icon={SquareTerminal} running>
          bun test
        </Tool>
      </>
    ),
    gemini: (
      <>
        <Ask>{s.geminiAsk}</Ask>
        <p>{s.geminiReply}</p>
      </>
    ),
    grok: (
      <>
        <Ask>{s.grokAsk}</Ask>
        <p>{s.grokReply}</p>
      </>
    ),
    cursor: (
      <>
        <Ask>{s.cursorAsk}</Ask>
        <Tool icon={SquareTerminal}>grep -rn "parse(" src</Tool>
        <Tool icon={Pencil} running>
          Edit src/index.ts
        </Tool>
      </>
    ),
    opencode: (
      <>
        <Ask>{s.opencodeAsk}</Ask>
        <Tool icon={SquareTerminal}>git log --oneline -5</Tool>
        <p>{s.opencodeReply}</p>
      </>
    ),
  };
  return <div className="flex flex-col items-start gap-2.5 leading-normal">{chats[agent]}</div>;
}

function Ask({ children }: { children: ReactNode }) {
  return <p className="mb-1 max-w-[85%] self-end rounded-lg bg-fill px-3 py-2">{children}</p>;
}

function Tool({ icon: Icon, running, children }: { icon: LucideIcon; running?: boolean; children: ReactNode }) {
  return (
    <p className="flex max-w-full items-center gap-2 font-mono text-xs text-muted">
      <Icon className={`size-3.5 shrink-0 ${running ? "text-primary" : ""}`} />
      <span className={`truncate ${running ? "text-fg" : ""}`}>{children}</span>
      {running ? (
        <LoaderCircle className="size-3 shrink-0 animate-spin text-primary motion-reduce:animate-none" />
      ) : (
        <Check className="size-3 shrink-0" />
      )}
    </p>
  );
}
