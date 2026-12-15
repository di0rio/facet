import type { CSSProperties } from "react";
import { t } from "@/i18n/generated";
import { REPO_URL } from "@/lib/links";
import { Download } from "./Download";
import { Wrap } from "./Section";
import { Stage } from "./Stage";

const order = (i: number) => ({ "--i": i }) as CSSProperties;

export function Hero({ downloadUrl, osName }: { downloadUrl: string; osName: string | null }) {
  const h = t.components.hero;
  return (
    <section className="overflow-x-clip">
      <Wrap className="relative z-10 pt-16 sm:pt-24">
        <h1 className="text-[clamp(3rem,7.4vw,6.25rem)] font-semibold leading-[0.98] tracking-[-0.045em]">
          <span style={order(0)} className="enter block">
            {h.line1}
          </span>
          <span style={order(1)} className="enter block text-muted">
            {h.line2}
          </span>
        </h1>
        <p style={order(2)} className="enter mt-6 max-w-[52ch] text-pretty text-lg text-muted">
          {h.sub}
        </p>
        <div style={order(3)} className="enter mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Download url={downloadUrl} osName={osName} />
          <a href={REPO_URL} className="py-2.5 underline decoration-line underline-offset-4 hover:decoration-fg">
            {h.source}
          </a>
        </div>
      </Wrap>
      <Stage />
    </section>
  );
}
