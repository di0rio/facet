import { headers } from "next/headers";
import { Agents } from "@/components/Agents";
import { Faq } from "@/components/Faq";
import { Features } from "@/components/Features";
import { Footer } from "@/components/Footer";
import { Hero } from "@/components/Hero";
import { Nav } from "@/components/Nav";
import { Savings } from "@/components/Savings";
import { setLocale } from "@/i18n/generated";
import { LATEST_URL } from "@/lib/links";
import { OS_NAMES } from "@/lib/os";
import { detectOs, getRelease } from "@/lib/release";

export default async function Home() {
  await setLocale();
  const [release, ua] = await Promise.all([getRelease(), headers().then((h) => h.get("user-agent") ?? "")]);
  const os = detectOs(ua);
  // Download fetches the visitor's file when the system is known; otherwise it opens the releases page.
  const main = os ? release?.assets.find((a) => a.os === os) : undefined;
  return (
    <div className="mx-auto max-w-5xl px-5 sm:px-8">
      <Nav />
      <main id="main" className="grid gap-20 pt-12 pb-20 sm:gap-24 sm:pt-20">
        <Hero downloadUrl={main?.url ?? LATEST_URL} osName={os && main ? OS_NAMES[os] : null} />
        <Agents />
        <Features />
        <Savings />
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
