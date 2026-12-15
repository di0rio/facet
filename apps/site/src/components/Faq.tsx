import { Plus } from "lucide-react";
import { t } from "@/i18n/generated";
import { Section } from "./Section";

export function Faq() {
  const f = t.components.faq;
  const items = [f.plan, f.agents, f.missing, f.platforms, f.price, f.updates, f.privacy, f.import];
  return (
    <Section agent="opencode">
      <div className="grid gap-10 pt-12 sm:pt-16 lg:grid-cols-12">
        <h2 className="text-3xl font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[2.75rem] lg:col-span-5">
          {f.title}
        </h2>
        <div className="lg:col-span-7">
          {items.map((item) => (
            <details key={item.q} className="border-b border-line">
              <summary className="flex items-center justify-between gap-6 py-4 text-lg font-medium">
                {item.q}
                <Plus aria-hidden="true" className="size-4 shrink-0 text-muted" />
              </summary>
              <p className="max-w-[65ch] text-pretty pb-6 text-muted">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </Section>
  );
}
