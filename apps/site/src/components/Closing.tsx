"use client";

import { ChevronDown, Download } from "lucide-react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n/generated";
import { LATEST_URL } from "@/lib/links";
import { type Asset, OS_NAMES, OS_ORDER, type Os, type Release } from "@/lib/os";
import { BigMark } from "./BigMark";
import { Party } from "./Party";

const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

/**
 * The page's ending and its download: a glass card floating, tilted, over the giant wordmark,
 * with the six pets landing on its top edge. The visitor's system gets the big button; every
 * other file sits one click away.
 */
export function Closing({ release, os }: { release: Release | null; os: Os | null }) {
  const d = t.components.download;
  const reduced = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end end"] });
  // The card settles as it comes up: from a steeper tilt and lower down to its resting angle.
  const tilt = useTransform(scrollYProgress, [0, 0.8], [-9, -3]);
  const [open, setOpen] = useState(false);
  // While the file list is open the card straightens, because tilted rows are hard to read.
  const level = useSpring(0, { stiffness: 220, damping: 26 });
  useEffect(() => level.set(open ? 3 : 0), [open, level]);
  const rotate = useTransform(() => tilt.get() + level.get());
  const y = useTransform(scrollYProgress, [0, 0.8], [120, 0]);
  const rx = useSpring(useMotionValue(0), { stiffness: 200, damping: 20 });
  const ry = useSpring(useMotionValue(0), { stiffness: 200, damping: 20 });

  const main = os ? release?.assets.find((a) => a.os === os) : undefined;
  const others = OS_ORDER.map((o) => ({ o, files: release?.assets.filter((a) => a.os === o) ?? [] }));

  return (
    <section
      ref={ref}
      id="download"
      className="section-glow relative isolate scroll-mt-10 overflow-hidden px-5 pt-40 sm:px-8"
    >
      <div className="relative z-10 mx-auto w-full max-w-[540px] [perspective:1200px]">
        <motion.div style={reduced ? undefined : { rotate, y, rotateX: rx, rotateY: ry }} className="relative">
          <Party />
          <div
            onPointerMove={(e) => {
              if (reduced || e.pointerType !== "mouse") return;
              const r = e.currentTarget.getBoundingClientRect();
              ry.set(((e.clientX - r.left) / r.width - 0.5) * 8);
              rx.set(-((e.clientY - r.top) / r.height - 0.5) * 8);
            }}
            onPointerLeave={() => {
              rx.set(0);
              ry.set(0);
            }}
            className="glass spot rim rounded-[28px] p-7 shadow-[0_40px_120px_-30px_rgba(0,0,0,.9),0_0_120px_-40px_var(--primary)] sm:p-8"
          >
            <div className="flex items-center justify-between gap-4">
              <Image
                src="/mark.svg"
                alt=""
                width={44}
                height={44}
                className="drop-shadow-[0_6px_18px_var(--rim-spot)]"
              />
              {release && (
                <span className="rounded-full bg-hover px-2.5 py-1 font-mono text-[12px] text-fg-2">
                  {release.version}
                </span>
              )}
            </div>
            <h2 className="mt-6 text-balance font-serif text-5xl leading-[1.02]">{d.title}</h2>
            <p className="mt-3 text-pretty text-fg-3">{d.sub}</p>

            <a
              href={main?.url ?? release?.url ?? LATEST_URL}
              className="group relative mt-7 flex h-14 items-center justify-center gap-2.5 overflow-hidden rounded-2xl bg-fg px-5 font-medium text-bg shadow-[0_10px_40px_-10px_var(--primary)] transition-transform duration-150 active:scale-[.98]"
            >
              <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent)] opacity-0 transition-[left,opacity] duration-700 ease-[var(--ease)] group-hover:left-[120%] group-hover:opacity-100" />
              <Download className="size-[18px] transition-transform duration-300 ease-[var(--spring)] group-hover:translate-y-0.5" />
              {os && main ? d.button({ os: OS_NAMES[os] }) : d.pick}
              {main && (
                <span className="hidden text-sm font-normal opacity-55 sm:inline">
                  · {main.kind} · {mb(main.size)}
                </span>
              )}
            </a>
            {os === "mac" && <p className="mt-3 text-[13px] text-fg-3">{d.mac}</p>}
            {!release && <p className="mt-3 text-[13px] text-fg-3">{d.noList}</p>}

            {release && (
              <div className="mt-5 border-t border-line pt-3">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls="other-files"
                  onClick={() => setOpen((v) => !v)}
                  className="-mx-2 flex w-[calc(100%+16px)] items-center justify-between rounded-xl px-2 py-2 text-sm text-fg-2 transition-colors hover:bg-hover hover:text-fg"
                >
                  {d.others}
                  <ChevronDown
                    className={`size-4 transition-transform duration-300 ease-[var(--spring)] ${open ? "rotate-180" : ""}`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.div
                      id="other-files"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      {/* One row per system: its name, then each file as a chip with its size. */}
                      <div className="grid gap-2.5 pt-2 pb-1">
                        {others.map(({ o, files }) => (
                          <div key={o} className="grid items-start gap-1.5 sm:grid-cols-[72px_1fr] sm:gap-3">
                            <span className="text-[12.5px] font-medium text-fg-3 sm:pt-1.5">{OS_NAMES[o]}</span>
                            <div className="flex flex-wrap gap-1.5">
                              {files.map((a) => (
                                <File key={a.name} asset={a} />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="mt-3 text-[12.5px] leading-relaxed text-fg-3">{d.mac}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
            <p className="mt-5 text-[12.5px] leading-relaxed text-fg-3">{d.needs}</p>
          </div>
        </motion.div>
      </div>
      {/* The wordmark sits behind the card's lower half, so the card reads as floating over it. */}
      <div className="-mt-6 sm:-mt-24">
        <BigMark />
      </div>
    </section>
  );
}

function File({ asset }: { asset: Asset }) {
  return (
    <a
      href={asset.url}
      className="group/file inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-hover pr-3 pl-2.5 text-[13px] text-fg-2 transition-[background-color,color,border-color] hover:border-[color-mix(in_srgb,var(--primary)_45%,transparent)] hover:text-fg"
    >
      <Download className="size-3.5 text-primary transition-transform duration-300 ease-[var(--spring)] group-hover/file:translate-y-px" />
      {asset.kind}
      <span className="text-[11px] text-fg-3 tabular-nums">{mb(asset.size)}</span>
    </a>
  );
}
