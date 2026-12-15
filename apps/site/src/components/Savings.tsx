import { getLocale, t } from "@/i18n/generated";
import { COMPARATIVO_URL } from "@/lib/links";
import { Head, Section } from "./Section";

/** Measured numbers from the README ("How much it saves"); never round them up for effect. */
export function Savings() {
  const s = t.components.savings;
  const tag = getLocale() === "pt" ? "pt-BR" : "en-US";
  const usd = (n: number) => n.toLocaleString(tag, { style: "currency", currency: "USD" });
  const num = (n: number) => `~${n.toLocaleString(tag)}`;
  const rows = [
    { label: s.contextLabel, how: s.contextHow, term: num(61_500), facet: num(1_900) },
    { label: s.editLabel, how: s.editHow, term: usd(0.2), facet: usd(0.08) },
    { label: s.refactorLabel, how: s.refactorHow, term: usd(1.28), facet: usd(0.74) },
  ];
  const big = "block text-2xl font-semibold tracking-[-0.04em] tabular-nums sm:text-6xl";
  return (
    <Section agent="claude">
      <Head title={s.title} rest={s.rest}>
        {s.sub}
      </Head>
      <table className="mt-12 w-full border-collapse text-left sm:mt-16">
        <thead className="text-sm text-muted">
          <tr>
            <th scope="col" className="pb-3 font-normal">
              {s.task}
            </th>
            <th scope="col" className="pb-3 pl-4 text-right font-normal">
              Terminal
            </th>
            <th scope="col" className="pb-3 pl-4 text-right font-normal">
              Facet
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-line">
              <th scope="row" className="py-6 font-normal sm:py-8">
                <span className="block max-w-[30ch] text-balance">{r.label}</span>
                <span className="mt-1 block text-sm text-muted">{r.how}</span>
              </th>
              <td className="py-6 pl-4 text-right text-muted sm:py-8">
                <span className={big}>{r.term}</span>
              </td>
              <td className="py-6 pl-4 text-right text-primary sm:py-8">
                <span className={big}>{r.facet}</span>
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
    </Section>
  );
}
