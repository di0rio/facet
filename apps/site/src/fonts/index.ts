import localFont from "next/font/local";

// Geist and Geist Mono as Google Fonts serves them, cut to what the page draws: the core, preloaded,
// and the rest, which only loads when a character needs it. The files and the ranges come from
// scripts/subset-fonts.py: don't edit the ranges by hand. Their fallbacks are in globals.css.
// "optional": a font that misses the first paint waits for the next page instead of swapping in and
// moving the text; until then the fallback, cut to Geist's metrics, stands in.
const sans = localFont({
  src: "./Geist-core.woff2",
  variable: "--font-geist",
  weight: "100 900",
  display: "optional",
  preload: true,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value: "U+20-7E, U+A0, U+B7, U+C9, U+E0-E1, U+E3, U+E7, U+E9-EA, U+ED, U+F3-F5, U+FA, U+201C-201D, U+2026",
    },
  ], // sans-core
});
const sansExtended = localFont({
  src: "./Geist-extended.woff2",
  variable: "--font-geist-extended",
  weight: "100 900",
  display: "optional",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+A1-AC, U+AE-B6, U+B8-C8, U+CA-DF, U+E2, U+E4-E6, U+E8, U+EB-EC, U+EE-F2, U+F6-F9, U+FB-113, U+116-12B, U+12E-137, U+139-13E, U+141-148, U+14A-14D, U+150-17E, U+18F, U+192, U+1A0-1A1, U+1AF-1B0, U+1CD-1CE, U+1E4-1E9, U+218-21B, U+237, U+259, U+2B9, U+2BC, U+2C6-2C8, U+2DA, U+2DC-2DD, U+300-301, U+303-304, U+308-309, U+323, U+400-45F, U+462-463, U+46A-46B, U+472-475, U+490-493, U+496-497, U+49A-49B, U+4A2-4A3, U+4AE-4B3, U+4B6-4B7, U+4BA-4BB, U+4C0, U+4CF, U+4D8-4D9, U+4E2-4E3, U+4E8-4E9, U+4EE-4EF, U+1E20-1E21, U+1E80-1E85, U+1E9E, U+1EA0-1EF9, U+2013-2014, U+2018-201A, U+201E, U+2020-2022, U+2028-2029, U+2030, U+2032-2033, U+2039-203A, U+2044, U+20AA, U+20AC, U+20B1, U+20B4, U+20B9, U+20BD, U+2116, U+2122, U+2191, U+2193, U+2212, U+A78B-A78C",
    },
  ], // sans-extended
});
const mono = localFont({
  src: "./GeistMono-core.woff2",
  variable: "--font-geist-mono",
  weight: "400",
  display: "optional",
  preload: true,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value: "U+20-7E, U+A0, U+B7, U+C9, U+E0-E1, U+E3, U+E7, U+E9-EA, U+ED, U+F3-F5, U+FA, U+201C-201D, U+2026",
    },
  ], // mono-core
});
const monoExtended = localFont({
  src: "./GeistMono-extended.woff2",
  variable: "--font-geist-mono-extended",
  weight: "400",
  display: "optional",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+A1-AC, U+AE-B6, U+B8-C8, U+CA-DF, U+E2, U+E4-E6, U+E8, U+EB-EC, U+EE-F2, U+F6-F9, U+FB-113, U+116-12B, U+12E-131, U+134-137, U+139-13E, U+141-148, U+14A-14D, U+150-17E, U+18F, U+192, U+1A0-1A1, U+1AF-1B0, U+1CD-1CE, U+1E4-1E9, U+218-21B, U+237, U+259, U+2B9, U+2BC, U+2C6-2C8, U+2DA, U+2DC-2DD, U+300-301, U+303-304, U+308-309, U+323, U+400-45F, U+462-463, U+46A-46B, U+472-475, U+490-493, U+496-497, U+49A-49B, U+4A2-4A3, U+4AE-4B3, U+4B6-4B7, U+4BA-4BB, U+4C0, U+4CF, U+4D8-4D9, U+4E2-4E3, U+4E8-4E9, U+4EE-4EF, U+1E20-1E21, U+1E80-1E85, U+1E9E, U+1EA0-1EF9, U+2013-2014, U+2018-201A, U+201E, U+2020-2022, U+2028-2029, U+2030, U+2032-2033, U+2039-203A, U+2044, U+20AA, U+20AC, U+20B1, U+20B4, U+20B9, U+20BD, U+2116, U+2122, U+2191, U+2193, U+2212, U+2500-259F, U+A78B-A78C",
    },
  ], // mono-extended
});

export const fonts = [sans, sansExtended, mono, monoExtended].map((f) => f.variable).join(" ");
