import { t } from "@/i18n/generated";
import { AGENT_NAMES, AGENTS, BETA, COMMANDS, SIGN_IN } from "@/lib/agents";
import { Pet } from "./Pet";

export function Agents() {
  const a = t.components.agents;
  return (
    <section>
      <h2 className="text-2xl font-semibold tracking-tight">{a.title}</h2>
      <p className="mt-3 max-w-[65ch] text-pretty text-muted">{a.sub}</p>
      <table className="mt-8 w-full border-collapse text-left text-sm">
        <thead className="text-muted">
          <tr>
            <th scope="col" className="pb-2 font-normal">
              {a.agent}
            </th>
            <th scope="col" className="pb-2 font-normal">
              {a.command}
            </th>
            <th scope="col" className="hidden pb-2 font-normal sm:table-cell">
              {a.signIn}
            </th>
          </tr>
        </thead>
        <tbody>
          {AGENTS.map((x) => (
            <tr key={x} data-agent={x} className="border-t border-line">
              <th scope="row" className="py-2 pr-4 font-medium">
                <span className="flex items-center gap-3">
                  <Pet agent={x} />
                  <span>
                    {AGENT_NAMES[x]}
                    {BETA.has(x) && <span className="font-normal text-muted"> ({a.beta})</span>}
                  </span>
                </span>
              </th>
              <td className="py-2 pr-4 font-mono text-[13px]">{COMMANDS[x]}</td>
              <td className="hidden py-2 font-mono text-[13px] sm:table-cell">{SIGN_IN[x]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-sm text-muted">{a.betaNote}</p>
    </section>
  );
}
