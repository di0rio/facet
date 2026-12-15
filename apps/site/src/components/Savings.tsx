import { getLocale, t } from "@/i18n/generated";
import { COMPARATIVO_URL } from "@/lib/links";

/** Measured numbers from the README ("How much it saves"); never round them up for effect. */
export function Savings() {
  const s = t.components.savings;
  const tag = getLocale() === "pt" ? "pt-BR" : "en-US";
  const usd = (n: number) => n.toLocaleString(tag, { style: "currency", currency: "USD" });
  const num = (n: number) => `~${n.toLocaleString(tag)}`;
  const rows = [
    { label: s.editLabel, how: s.editHow, term: 0.2, facet: 0.08, fmt: usd },
    { label: s.refactorLabel, how: s.refactorHow, term: 1.28, facet: 0.74, fmt: usd },
    { label: s.contextLabel, how: s.contextHow, term: 61_500, facet: 1_900, fmt: num },
  ];
  return (
    <section>
      <h2 className="text-2xl font-semibold tracking-tight">{s.title}</h2>
      <p className="mt-3 max-w-[65ch] text-pretty text-muted">{s.sub}</p>
      <table className="mt-8 w-full border-collapse text-left">
        <thead className="text-sm text-muted">
          <tr>
            <th scope="col" className="pb-2 font-normal">
              {s.task}
            </th>
            <th scope="col" className="pb-2 pl-4 text-right font-normal">
              Terminal
            </th>
            <th scope="col" className="pb-2 pl-4 text-right font-normal">
              Facet
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-line align-top">
              <th scope="row" className="py-4 font-normal">
                {r.label}
                <span className="mt-0.5 block text-sm text-muted">{r.how}</span>
              </th>
              <td className="py-4 pl-4 text-right tabular-nums text-muted">{r.fmt(r.term)}</td>
              <td className="py-4 pl-4 text-right font-medium tabular-nums">
                {r.fmt(r.facet)}
                <span className="block text-sm font-normal text-muted">
                  {r.fmt === num ? "~" : ""}−{Math.round((1 - r.facet / r.term) * 100)}%
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <a
        href={COMPARATIVO_URL}
        className="mt-4 inline-block text-sm underline decoration-line underline-offset-4 hover:decoration-fg"
      >
        {s.method}
      </a>
    </section>
  );
}
