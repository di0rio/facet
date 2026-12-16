import type { Metadata } from "next";
import { fonts } from "@/fonts";
import { setLocale, t } from "@/i18n/generated";
import "./globals.css";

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
    <html lang={locale} className={fonts}>
      <body>{children}</body>
    </html>
  );
}
