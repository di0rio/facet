import Image from "next/image";
import home from "@/assets/home.webp";
import { t } from "@/i18n/generated";
import { REPO_URL } from "@/lib/links";

export function Hero({ downloadUrl, osName }: { downloadUrl: string; osName: string | null }) {
  const h = t.components.hero;
  return (
    <section>
      <h1 className="max-w-3xl text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
        {h.title}
      </h1>
      <p className="mt-5 max-w-[60ch] text-pretty text-lg text-muted">{h.sub}</p>
      <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
        <a href={downloadUrl} className="rounded-lg bg-fg px-4 py-2.5 font-medium text-bg hover:opacity-90">
          {osName ? h.downloadFor({ os: osName }) : h.downloadAny}
        </a>
        <a href={REPO_URL} className="py-2.5 underline decoration-line underline-offset-4 hover:decoration-fg">
          {h.source}
        </a>
      </div>
      <p className="mt-3 text-sm text-muted">{h.meta}</p>
      {/* A real capture of the app at 2x. */}
      <Image
        src={home}
        alt={h.shotAlt}
        sizes="(min-width: 1024px) 960px, 100vw"
        quality={95}
        priority
        className="mt-12 h-auto w-full rounded-xl border border-line"
      />
    </section>
  );
}
