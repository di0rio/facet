import "server-only";

const REPO = "di0rio/facet";

import type { Asset, Os, Release } from "./os";

// Installers only: the .sig files, latest.json and the .app.tar.gz bundles are for the updater.
const KINDS: [RegExp, Os, string][] = [
  [/\.AppImage$/, "linux", "AppImage"],
  [/\.deb$/, "linux", ".deb"],
  [/\.rpm$/, "linux", ".rpm"],
  [/-setup\.exe$/, "windows", "Installer (.exe)"],
  [/\.msi$/, "windows", ".msi"],
  [/aarch64\.dmg$/, "mac", "Apple Silicon"],
  [/x64\.dmg$/, "mac", "Intel"],
];

type GhAsset = { name: string; browser_download_url: string; size: number };

/** The latest release from GitHub, refreshed hourly. null when GitHub can't be reached. */
export async function getRelease(): Promise<Release | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const data: { tag_name: string; html_url: string; assets: GhAsset[] } = await res.json();
    const assets: Asset[] = [];
    for (const [re, os, kind] of KINDS) {
      const a = data.assets.find((x) => re.test(x.name));
      if (a) assets.push({ name: a.name, url: a.browser_download_url, size: a.size, os, kind });
    }
    return { version: data.tag_name, url: data.html_url, assets };
  } catch {
    return null;
  }
}

/** The visitor's desktop system from the user agent; null on phones and anything unknown. */
export function detectOs(ua: string): Os | null {
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return null;
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  if (/Linux|X11/i.test(ua)) return "linux";
  return null;
}
