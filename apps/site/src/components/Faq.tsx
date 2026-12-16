import { Plus } from "lucide-react";
import { t } from "@/i18n/generated";
import { TITLE } from "@/lib/layout";
import { Section } from "./Section";

export function Faq() {
  const f = t.components.faq;
  const items = [f.plan, f.missing, f.platforms, f.price, f.privacy, f.import, f.usage, f.phone];
  return (
    <Section agent="opencode">
      <div className="grid gap-x-8 gap-y-8 pt-10 sm:pt-16 lg:grid-cols-12">
        <h2 className={`${TITLE} lg:col-span-5`}>{f.title}</h2>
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
