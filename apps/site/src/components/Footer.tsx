import { t } from "@/i18n/generated";
import { LATEST_URL, LICENSE_URL, REPO_URL } from "@/lib/links";

export function Footer() {
  const f = t.components.footer;
  const links = [
    { href: LATEST_URL, label: f.releases },
    { href: `${REPO_URL}/issues`, label: f.issues },
    { href: LICENSE_URL, label: f.licenseLink },
  ];
  return (
    <footer className="border-t border-line py-8 text-sm text-muted">
      <ul className="flex flex-wrap gap-x-6">
        {links.map((l) => (
          <li key={l.href}>
            <a href={l.href} className="inline-block py-1.5 hover:text-fg">
              {l.label}
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-[75ch] text-pretty">{f.legal}</p>
    </footer>
  );
}
