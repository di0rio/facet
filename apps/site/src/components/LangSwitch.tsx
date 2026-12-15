"use client";

import { getLocale, updateLocale } from "@/i18n/generated";

/** Names the other language in its own words, which is what a click switches to. */
export function LangSwitch() {
  const other = getLocale() === "en" ? "pt" : "en";
  return (
    <button
      type="button"
      lang={other}
      // The generated `t` is bound when the page loads, so a fresh render is the reliable switch.
      onClick={async () => {
        await updateLocale(other);
        location.reload();
      }}
      className="py-1.5 text-muted lg:py-0 hover:text-fg"
    >
      {other === "pt" ? "Português" : "English"}
    </button>
  );
}
