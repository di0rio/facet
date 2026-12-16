import Image from "next/image";
import { t } from "@/i18n/generated";
import { Wrap } from "./Section";

export function Nav({ downloadUrl }: { downloadUrl: string }) {
  const n = t.components.nav;
  return (
    <header className="nav sticky top-0 z-20 text-sm">
      <Wrap className="flex h-14 items-center justify-between">
        <a
          href="#main"
          className="fixed top-2 left-3 z-10 -translate-y-20 rounded-lg bg-fg px-3 py-2 text-bg focus:translate-y-0"
        >
          {n.skip}
        </a>
        <span className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <Image src="/mark.svg" alt="" width={22} height={22} priority />
          Facet
        </span>
        <a
          href={downloadUrl}
          className="press rounded-lg bg-fg px-3 py-1.5 font-medium pointer-coarse:py-2.5 text-bg hover:opacity-90"
        >
          {n.download}
        </a>
      </Wrap>
    </header>
  );
}
