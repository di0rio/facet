"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n/generated";
import { GAP, TITLE } from "@/lib/layout";
import { Pet } from "./Pet";
import { Wrap } from "./Section";

/** The questions, asked to the rubber duck: it reads along while an answer is open. */
export function Faq() {
  const f = t.components.faq;
  const items = [f.plan, f.ready, f.missing, f.platforms, f.price, f.privacy, f.import, f.usage, f.phone];
  const [open, setOpen] = useState<string | null>(null);
  const [cheer, setCheer] = useState(0);
  return (
    <section data-agent="opencode" className={GAP}>
      <Wrap className="grid gap-x-8 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-28">
            <h2 className={TITLE}>{f.title}</h2>
            <Pet
              agent="opencode"
              px={11}
              cheer={cheer}
              mode={open ? "reading" : "idle"}
              className="duck mt-4 h-[242px] w-[286px]"
            />
          </div>
        </div>
        <div className="lg:col-span-7">
          {items.map((item) => (
            <details
              key={item.q}
              name="duck"
              className="border-b border-line"
              onToggle={(e) => {
                const now = e.currentTarget.open;
                setOpen((was) => (now ? item.q : was === item.q ? null : was));
                if (now) setCheer((n) => n + 1);
              }}
            >
              <summary className="flex items-center justify-between gap-6 py-5 text-lg font-medium">
                {item.q}
                <Plus aria-hidden="true" className="size-4 shrink-0 text-muted" />
              </summary>
              <p className="max-w-[65ch] text-pretty pb-6 text-muted">{item.a}</p>
            </details>
          ))}
        </div>
      </Wrap>
    </section>
  );
}
