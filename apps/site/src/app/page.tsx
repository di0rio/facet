import { headers } from "next/headers";
import { AgentSprite } from "@/components/AgentLogo";
import { Agents } from "@/components/Agents";
import { Faq } from "@/components/Faq";
import { Features } from "@/components/Features";
import { Footer } from "@/components/Footer";
import { Hero } from "@/components/Hero";
import { HowItWorks } from "@/components/HowItWorks";
import { Nav } from "@/components/Nav";
import { Savings } from "@/components/Savings";
import { Statement } from "@/components/Statement";
import { setLocale } from "@/i18n/generated";
import { LATEST_URL, REPO_URL } from "@/lib/links";
import { OS_NAMES } from "@/lib/os";
import { detectOs, getRelease } from "@/lib/release";

export default async function Home() {
  await setLocale();
  const [release, ua] = await Promise.all([getRelease(), headers().then((h) => h.get("user-agent") ?? "")]);
  const os = detectOs(ua);
  // Download buttons fetch the visitor's file when the system is known; otherwise the releases page.
  const main = os ? release?.assets.find((a) => a.os === os) : undefined;
  const downloadUrl = main?.url ?? LATEST_URL;
  return (
    <>
      <AgentSprite />
      <Nav downloadUrl={downloadUrl} />
      <main id="main">
        <Hero downloadUrl={downloadUrl} osName={os && main ? OS_NAMES[os] : null} sourceUrl={REPO_URL} />
        <Statement />
        <Agents />
        <HowItWorks />
        <Features />
        <Savings />
        <Faq downloadUrl={downloadUrl} />
      </main>
      <Footer />
    </>
  );
}
