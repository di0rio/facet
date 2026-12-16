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
      <Wrap className="relative z-10 pt-14 sm:pt-20 lg:grid lg:grid-cols-12 lg:items-end lg:gap-8">
        <h1 className="text-[clamp(3rem,7.4vw,6.25rem)] font-semibold leading-[0.98] tracking-[-0.045em] lg:col-span-7">
          {[h.line1, h.line2].map((line, i) => (
            <span key={line} className="line">
              <span style={order(i)}>{line}</span>
            </span>
          ))}
        </h1>
        <div className="lg:col-span-5 lg:pb-3">
          <p style={order(2)} className="enter solid mt-6 max-w-[46ch] lg:mt-0 text-pretty text-lg text-muted">
            {h.sub}
          </p>
          <div style={order(3)} className="enter mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Download url={downloadUrl} osName={osName} />
            <a href={REPO_URL} className="py-2.5 underline decoration-line underline-offset-4 hover:decoration-fg">
              {h.source}
            </a>
          </div>
        </div>
      </Wrap>
      <Stage />
    </section>
  );
}
