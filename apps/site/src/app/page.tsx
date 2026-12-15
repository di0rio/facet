import { headers } from "next/headers";
import { AgentSprite } from "@/components/AgentLogo";
import { Agents } from "@/components/Agents";
import { CodeMode } from "@/components/CodeMode";
import { Effort } from "@/components/Effort";
import { Faq } from "@/components/Faq";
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
  const download = { downloadUrl: main?.url ?? LATEST_URL, osName: os && main ? OS_NAMES[os] : null };
  return (
    <>
      <AgentSprite />
      <Nav downloadUrl={download.downloadUrl} />
      <main id="main">
        <Hero {...download} />
        <Agents />
        <CodeMode />
        <Effort />
        <Savings />
        <Faq />
      </main>
      <Footer {...download} />
    </>
  );
}
