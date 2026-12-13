"use client";

import { Languages } from "lucide-react";
import { getLocale, updateLocale } from "@/i18n/generated";

type Locale = "en" | "pt";

/** The generated `t` is bound when the page loads, so a fresh render is the reliable switch. */
export async function switchLocale(l: Locale) {
  if (l === getLocale()) return;
  await updateLocale(l);
  location.reload();
}

// Each language is named in its own words, as language pickers do, so these stay untranslated.
const NAME: Record<Locale, string> = { en: "English", pt: "Português" };
const GO: Record<Locale, string> = { en: "Switch to English", pt: "Mudar para português" };

/**
 * One button instead of a two-way pill: it shows the language you're reading, and on hover the
 * label rolls over to the other one, which is what a click switches to. `full` spells the names out.
 */
export function LangSwitch({ full = false }: { full?: boolean }) {
  const locale = getLocale() as Locale;
  const other: Locale = locale === "en" ? "pt" : "en";
  const label = (l: Locale) => (full ? NAME[l] : l.toUpperCase());
  const roll = "col-start-1 row-start-1 transition-transform duration-300 ease-[var(--ease)]";
  return (
    <button
      type="button"
      lang={other}
      onClick={() => switchLocale(other)}
      aria-label={GO[other]}
      title={GO[other]}
      // Spelled out it sits in running text, so its icon lines up with the text edge, not the pad.
      className={`group inline-flex h-9 items-center ${full ? "-ml-3" : ""} gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-fg-3 transition-[color,background-color,transform] duration-150 ease-out hover:bg-hover hover:text-fg focus-visible:text-fg active:scale-[.97]`}
    >
      <Languages aria-hidden="true" className="size-[15px] shrink-0" />
      <span aria-hidden="true" className="grid overflow-hidden leading-5">
        <span className={`${roll} group-hover:-translate-y-full group-focus-visible:-translate-y-full`}>
          {label(locale)}
        </span>
        <span className={`${roll} translate-y-full group-hover:translate-y-0 group-focus-visible:translate-y-0`}>
          {label(other)}
        </span>
      </span>
    </button>
  );
}
