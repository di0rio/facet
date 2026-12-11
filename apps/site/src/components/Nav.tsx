"use client";

import { motion, useMotionValueEvent, useScroll, useSpring } from "motion/react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { getLocale, t } from "@/i18n/generated";
import { REPO_URL } from "@/lib/links";
import { GithubIcon } from "./icons";
import { switchLocale } from "./LangSwitch";
import { Magnetic } from "./Magnetic";

const SECTIONS = ["agents", "how", "savings"] as const;
type SectionId = (typeof SECTIONS)[number];

/**
 * A floating glass capsule: transparent over the hero, glass once the page scrolls. A pill slides
 * under the link of the section on screen, and a hairline along the bottom fills with progress.
 */
export function Nav() {
  const n = t.components.nav;
  const { scrollY, scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 200, damping: 40, restDelta: 0.001 });
  const [stuck, setStuck] = useState(false);
  const [active, setActive] = useState<SectionId | null>(null);
  useMotionValueEvent(scrollY, "change", (y) => setStuck(y > 24));

  // The section whose top half covers the middle of the screen is the one being read.
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(e.target.id as SectionId);
          else setActive((a) => (a === e.target.id ? null : a));
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const id of SECTIONS) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const locale = getLocale();
  const label: Record<SectionId, string> = { agents: n.agents, how: n.how, savings: n.savings };

  return (
    <>
      <a
        href="#main"
        className="fixed top-3 left-3 z-50 -translate-y-20 rounded-lg bg-fg px-3 py-2 text-bg focus:translate-y-0"
      >
        {n.skip}
      </a>
      <header className="fixed inset-x-0 top-3 z-40 px-3">
        <nav
          className={`relative mx-auto flex h-14 max-w-5xl items-center gap-2 rounded-full border pr-2.5 pl-5 transition-[background-color,border-color,box-shadow,backdrop-filter] duration-500 ease-[var(--ease)] ${
            stuck
              ? "lite-solid border-line bg-[color-mix(in_srgb,var(--card)_62%,transparent)] shadow-[inset_0_1px_0_rgba(255,255,255,.06),0_20px_50px_-20px_rgba(0,0,0,.7)] backdrop-blur-xl backdrop-saturate-150"
              : "border-transparent"
          }`}
        >
          <a href="#top" className="flex items-center gap-2.5 font-serif text-2xl">
            <Image src="/mark.svg" alt="" width={24} height={24} priority />
            Facet
          </a>

          <ul className="mx-auto hidden items-center gap-1 text-sm md:flex">
            {SECTIONS.map((id) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className={`relative block rounded-full px-3.5 py-1.5 transition-colors duration-200 ${active === id ? "text-fg" : "text-fg-3 hover:text-fg-2"}`}
                >
                  {active === id && (
                    <motion.span
                      layoutId="nav-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 -z-[1] rounded-full bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]"
                    />
                  )}
                  {label[id]}
                </a>
              </li>
            ))}
          </ul>

          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <fieldset
              className="flex h-9 items-center rounded-full border border-line bg-[color-mix(in_srgb,var(--fg)_4%,transparent)] p-0.5 text-[11px] font-medium"
              aria-label={n.language}
            >
              {(["en", "pt"] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={l === locale}
                  onClick={() => switchLocale(l)}
                  className="relative grid h-full w-8 place-items-center rounded-full uppercase tracking-wide text-fg-3 transition-colors hover:text-fg-2 aria-pressed:text-fg"
                >
                  {l === locale && (
                    <motion.span
                      layoutId="nav-lang"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-[color-mix(in_srgb,var(--fg)_12%,transparent)] shadow-[inset_0_1px_0_rgba(255,255,255,.08)]"
                    />
                  )}
                  <span className="relative">{l}</span>
                </button>
              ))}
            </fieldset>
            <a
              href={REPO_URL}
              aria-label={n.github}
              className="grid size-9 place-items-center rounded-full text-fg-3 transition-colors hover:bg-hover hover:text-fg"
            >
              <GithubIcon className="size-[17px]" />
            </a>
            <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-line sm:block" />
            <Magnetic>
              <a
                href="#download"
                className="inline-flex h-9 items-center rounded-full bg-fg px-4 text-sm font-medium text-bg shadow-[0_6px_24px_-8px_var(--primary)] transition-transform active:scale-[.96]"
              >
                {n.download}
              </a>
            </Magnetic>
          </div>

          {/* Reading progress, inside the capsule's bottom edge. */}
          <motion.span
            aria-hidden="true"
            style={{ scaleX: progress, opacity: stuck ? 1 : 0 }}
            className="absolute inset-x-6 bottom-0 h-px origin-left bg-[linear-gradient(90deg,transparent,var(--primary),var(--rim-2))] transition-opacity duration-500"
          />
        </nav>
      </header>
    </>
  );
}
