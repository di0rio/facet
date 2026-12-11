import Image from "next/image";
import { t } from "@/i18n/generated";
import { COMPARATIVO_URL, LATEST_URL, LICENSE_URL, REPO_URL } from "@/lib/links";
import { LangSwitch } from "./LangSwitch";

export function Footer() {
  const f = t.components.footer;
  const n = t.components.nav;
  const product = [
    { href: "#agents", label: n.agents },
    { href: "#how", label: n.how },
    { href: "#savings", label: n.savings },
    { href: "#faq", label: t.components.faq.kicker },
    { href: "#download", label: n.download },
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
    <footer className="relative z-10 border-t border-line px-5 pt-14 pb-8 sm:px-8">
      <div className="mx-auto grid max-w-6xl gap-12 md:grid-cols-[1.6fr_1fr_1fr]">
        <div>
          <a href="#top" className="inline-flex items-center gap-2.5 font-serif text-2xl">
            <Image src="/mark.svg" alt="" width={28} height={28} />
            Facet
          </a>
          <p className="mt-3 text-fg-3">{f.tagline}</p>
          <div className="mt-6">
            <LangSwitch />
          </div>
        </div>
        <FooterCol title={f.product} links={product} />
        <FooterCol title={f.project} links={project} />
      </div>
      <div className="mx-auto mt-12 flex max-w-6xl flex-col gap-3 border-t border-line pt-6 text-[13px] text-fg-3">
        <p className="max-w-3xl text-pretty leading-relaxed">{f.legal}</p>
        <p>{f.copyright({ year: String(year) })}</p>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  return (
    <nav aria-label={title}>
      <p className="font-mono text-xs uppercase tracking-[0.18em] text-fg-2">{title}</p>
      <ul className="mt-4 grid gap-2.5 text-sm text-fg-3">
        {links.map((l) => (
          <li key={l.href}>
            <a href={l.href} className="transition-colors hover:text-fg">
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
