import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Ribbons } from "@/ui/brand";
import { Providers } from "@/ui/providers";
import "@/ui/styles/tokens.css";
import "@/ui/styles/system.css";
import "@/ui/styles/additions.css";

// No metric-matched fallback for Montserrat: it would be an Arial that also covers Arabic,
// and Arabic text would never reach IBM Plex Sans Arabic.
const montserrat = localFont({
  src: "../ui/fonts/montserrat-latin.woff2",
  weight: "100 900",
  variable: "--font-montserrat",
  adjustFontFallback: false,
});
const plex = localFont({
  src: [
    { path: "../ui/fonts/plex-arabic-400.woff2", weight: "400" },
    { path: "../ui/fonts/plex-arabic-500.woff2", weight: "500" },
    { path: "../ui/fonts/plex-arabic-600.woff2", weight: "600" },
    { path: "../ui/fonts/plex-arabic-700.woff2", weight: "700" },
  ],
  variable: "--font-plex",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: { default: "CRM عبدالله بخيت", template: "%s | عبدالله بخيت" },
  icons: { icon: "/favicon.svg", apple: "/apple-icon.png" },
  appleWebApp: { title: "عبدالله بخيت" },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const jar = await cookies();
  const theme = jar.get("theme")?.value === "dark" ? "dark" : "light";
  const saved = jar.get("text-size")?.value;
  const size = saved === "small" || saved === "large" ? saved : "normal";
  return (
    <html lang="ar" dir="rtl" data-theme={theme} data-size={size} className={`${montserrat.variable} ${plex.variable}`}>
      <body>
        <Ribbons />
        <Providers theme={theme} size={size}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
