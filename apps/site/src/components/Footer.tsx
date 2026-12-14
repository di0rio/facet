import Image from "next/image";
import { t } from "@/i18n/generated";
import { COMPARATIVO_URL, LATEST_URL, LICENSE_URL, REPO_URL } from "@/lib/links";
import { LangSwitch } from "./LangSwitch";
import { PetMark } from "./PetMark";

/**
 * The page's end: the site links, the giant wordmark with the pets living on it, and the fine print
 * under it.
 */
export function Footer() {
  const f = t.components.footer;
  const n = t.components.nav;
  const product = [
    { href: "#agents", label: n.agents },
    { href: "#how", label: n.how },
    { href: "#savings", label: n.savings },
    { href: "#faq", label: t.components.faq.kicker },
  ];
  const project = [
    { href: REPO_URL, label: f.github },
    { href: LATEST_URL, label: f.releases },
    { href: COMPARATIVO_URL, label: t.components.savings.method },
    { href: LICENSE_URL, label: f.licenseLink },
  ];
  // The page renders per request (it reads the visitor's user agent), so the year is always current.
  const year = new Date().getFullYear();
  return (
    <footer className="relative isolate overflow-hidden pt-16 sm:pt-24">
      <div className="mx-auto grid max-w-6xl gap-10 border-t border-line px-5 pt-10 sm:grid-cols-[1.6fr_1fr_1fr] sm:px-8">
        <div>
          <a href="#top" className="inline-flex items-center gap-2.5 text-xl font-semibold tracking-[-0.03em]">
            <Image src="/mark.svg" alt="" width={28} height={28} />
            Facet
          </a>
          <p className="mt-3 text-fg-3">{f.tagline}</p>
          <div className="mt-6">
            <LangSwitch full />
          </div>
        </div>
        <FooterCol title={f.product} links={product} />
        <FooterCol title={f.project} links={project} />
      </div>

      <PetMark />

      <div className="relative z-10 mx-auto flex max-w-6xl flex-col gap-3 px-5 pt-4 pb-8 text-[12px] text-fg-3 sm:flex-row sm:items-start sm:justify-between sm:gap-10 sm:px-8">
        <p className="max-w-3xl text-pretty leading-relaxed">{f.legal}</p>
        <p className="shrink-0">{f.copyright({ year: String(year) })}</p>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  return (
    <nav aria-label={title}>
      <p className="text-sm font-medium text-fg-2">{title}</p>
      <ul className="mt-3 grid gap-0.5 text-sm text-fg-3">
        {links.map((l) => (
          <li key={l.href}>
            {/* The padding makes each link a finger-sized target without spreading the list. */}
            <a href={l.href} className="inline-block py-1.5 transition-colors hover:text-fg">
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
