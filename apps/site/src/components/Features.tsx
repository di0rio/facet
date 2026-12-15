import { t } from "@/i18n/generated";

export function Features() {
  const f = t.components.features;
  const items = [
    [f.splitTitle, f.splitBody],
    [f.codeTitle, f.codeBody],
    [f.chatTitle, f.chatBody],
    [f.modelsTitle, f.modelsBody],
  ];
  return (
    <section>
      <h2 className="text-2xl font-semibold tracking-tight">{f.title}</h2>
      <dl className="mt-6">
        {items.map(([title, body]) => (
          <div key={title} className="grid gap-1 border-t border-line py-5 sm:grid-cols-[1fr_2fr] sm:gap-8">
            <dt className="font-medium">{title}</dt>
            <dd className="max-w-[65ch] text-pretty text-muted">{body}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
