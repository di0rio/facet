"use client";

import { getLocale, t, updateLocale } from "@/i18n/generated";

/** The generated `t` is bound when the page loads, so a fresh render is the reliable switch. */
export async function switchLocale(l: "en" | "pt") {
  if (l === getLocale()) return;
  await updateLocale(l);
  location.reload();
}

/** Same switch as the nav's, for the footer: the generated `t` is bound at load, so a reload applies it. */
export function LangSwitch() {
  const locale = getLocale();
  return (
    <fieldset
      className="flex w-fit rounded-full border border-line p-0.5 text-[11px] font-medium"
      aria-label={t.components.footer.language}
    >
      {(["en", "pt"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={l === locale}
          onClick={() => switchLocale(l)}
          className="rounded-full px-3 py-1.5 uppercase tracking-wide text-fg-3 transition-colors hover:text-fg-2 aria-pressed:bg-hover aria-pressed:text-fg"
        >
          {l}
        </button>
      ))}
    </fieldset>
  );
}
