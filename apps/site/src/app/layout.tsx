import type { Metadata } from "next";
import { Instrument_Serif, Inter } from "next/font/google";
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

export async function generateMetadata(): Promise<Metadata> {
  await setLocale();
  return {
    title: "Facet · Six agents, one window",
    description: t.components.hero.sub,
    icons: { icon: "/icon.svg" },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await setLocale();
  return (
    // data-agent drives every themed colour; the hero changes it as it cycles agents.
    <html lang={locale} data-agent="claude" className={`${inter.variable} ${instrument.variable}`}>
      <head>
        {/* Marks that scripts run, so entrance effects may start hidden; without JS everything shows. */}
        <script>{`document.documentElement.classList.add("js")`}</script>
      </head>
      <body className="min-h-dvh overflow-x-clip">
        <SmoothScroll />
        <PointerLight />
        {children}
      </body>
    </html>
  );
}
