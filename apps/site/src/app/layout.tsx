import type { Metadata } from "next";
import { Instrument_Serif, Inter } from "next/font/google";
import { headers } from "next/headers";
import { PointerLight } from "@/components/PointerLight";
import { SmoothScroll } from "@/components/SmoothScroll";
import { setLocale, t } from "@/i18n/generated";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const instrument = Instrument_Serif({
  variable: "--font-instrument",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

// Also marks software rendering ("lite": no blur passes, no smooth scroll). ?lite=0/1 forces it for testing.
const LITE_SCRIPT = `(function(d){d.classList.add("js");var q=/[?&]lite=([01])/.exec(location.search),l;if(q)l=q[1]=="1";else try{var g=document.createElement("canvas").getContext("webgl"),e=g&&g.getExtension("WEBGL_debug_renderer_info"),x=g&&g.getExtension("WEBGL_lose_context");l=!g||/swiftshader|llvmpipe|softpipe|software|basic render/i.test(e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):"");x&&x.loseContext()}catch(_){l=1}if(l)d.classList.add("lite")})(document.documentElement)`;

export async function generateMetadata(): Promise<Metadata> {
  await setLocale();
  return {
    title: `Facet · ${t.components.footer.tagline}`,
    description: t.components.hero.sub,
    icons: { icon: "/icon.svg" },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [locale, h] = await Promise.all([setLocale(), headers()]);
  // The CSP in src/proxy.ts only runs inline scripts that carry this request's nonce.
  const nonce = h.get("x-nonce") ?? undefined;
  return (
    // data-agent drives every themed colour; the hero changes it as it cycles agents.
    <html
      lang={locale}
      suppressHydrationWarning
      data-agent="claude"
      className={`${inter.variable} ${instrument.variable}`}
    >
      <head>
        {/* Marks that scripts run, so entrance effects may start hidden; without JS everything shows. It edits <html> before hydration, hence suppressHydrationWarning there. */}
        <script nonce={nonce}>{LITE_SCRIPT}</script>
      </head>
      <body className="min-h-dvh overflow-x-clip">
        <SmoothScroll />
        <PointerLight />
        {children}
      </body>
    </html>
  );
}
