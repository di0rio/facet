import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { setLocale, t } from "@/i18n/generated";
import "./globals.css";

// The same faces as the app (web/public/fonts), so the page reads like Facet itself.
// "optional": a font that misses the first paint waits for the next page instead of swapping in and
// moving the text; until then next/font's fallback, cut to Geist's metrics, stands in.
const geist = Geist({ variable: "--font-geist", subsets: ["latin"], display: "optional" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "optional" });

export async function generateMetadata(): Promise<Metadata> {
  await setLocale();
  return {
    title: `Facet · ${t.components.footer.tagline}`,
    description: t.components.hero.sub,
    icons: { icon: "/icon.svg" },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await setLocale();
  return (
    <html lang={locale} className={`${geist.variable} ${geistMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
