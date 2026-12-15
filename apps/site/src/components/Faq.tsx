import { t } from "@/i18n/generated";

export function Faq() {
  const f = t.components.faq;
  const items = [f.plan, f.agents, f.missing, f.platforms, f.price, f.updates, f.privacy, f.import];
  return (
    <section>
      <h2 className="text-2xl font-semibold tracking-tight">{f.title}</h2>
      <div className="mt-6 border-b border-line">
        {items.map((item) => (
          <details key={item.q} className="border-t border-line">
            <summary className="py-4 font-medium marker:text-muted">{item.q}</summary>
            <p className="max-w-[65ch] text-pretty pb-5 text-muted">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
