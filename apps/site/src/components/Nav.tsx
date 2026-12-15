import Image from "next/image";
import { t } from "@/i18n/generated";
import { REPO_URL } from "@/lib/links";
import { LangSwitch } from "./LangSwitch";

export function Nav() {
  const n = t.components.nav;
  return (
    <header className="flex h-16 items-center gap-6 text-sm">
      <a
        href="#main"
        className="fixed top-3 left-3 z-10 -translate-y-20 rounded-lg bg-fg px-3 py-2 text-bg focus:translate-y-0"
      >
        {n.skip}
      </a>
      <span className="mr-auto flex items-center gap-2 text-base font-semibold">
        <Image src="/mark.svg" alt="" width={24} height={24} priority />
        Facet
      </span>
      <a href={REPO_URL} className="py-2 text-muted hover:text-fg">
        GitHub
      </a>
      <LangSwitch />
    </header>
  );
}
