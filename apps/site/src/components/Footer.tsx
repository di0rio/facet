import { t } from "@/i18n/generated";
import { LATEST_URL, LICENSE_URL, REPO_URL } from "@/lib/links";
import { Download } from "./Download";
import { LangSwitch } from "./LangSwitch";
import { PetMark } from "./PetMark";
import { Head, Section, Wrap } from "./Section";

/** The last call, then the giant wordmark with the six pets living on it, then the fine print. */
export function Footer({ downloadUrl, osName }: { downloadUrl: string; osName: string | null }) {
  const f = t.components.footer;
  const links = [
    { href: REPO_URL, label: "GitHub" },
    { href: LATEST_URL, label: f.releases },
    { href: `${REPO_URL}/issues`, label: f.issues },
    { href: LICENSE_URL, label: f.licenseLink },
  ];
  return (
    <footer className="relative isolate overflow-hidden">
      <Section agent="grok" after={<PetMark />}>
        <Head title={f.title} rest={f.rest} />
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Download url={downloadUrl} osName={osName} />
          <span className="text-muted">{f.systems}</span>
        </div>
      </Section>
      <Wrap className="relative z-10 flex flex-col gap-4 pt-4 pb-8 text-sm text-muted lg:flex-row lg:items-start lg:justify-between">
        <p className="max-w-[75ch] text-pretty">{f.legal}</p>
        <ul className="flex shrink-0 flex-wrap gap-x-6">
          {links.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="inline-block py-1.5 hover:text-fg lg:py-0">
                {l.label}
              </a>
            </li>
          ))}
          <li>
            <LangSwitch />
          </li>
        </ul>
      </Wrap>
    </footer>
  );
}
