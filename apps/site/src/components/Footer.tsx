import { t } from "@/i18n/generated";
import { REPO_URL } from "@/lib/links";

export function Footer() {
  const f = t.components.footer;
  return (
    <footer className="relative z-10 border-t border-line px-5 py-8 sm:px-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 text-sm text-fg-3 md:flex-row md:items-start">
        <p className="max-w-2xl text-pretty leading-relaxed">{f.legal}</p>
        <a href={`${REPO_URL}/blob/main/LICENSE`} className="shrink-0 hover:text-fg md:ml-auto">
          {f.license}
        </a>
      </div>
    </footer>
  );
}
