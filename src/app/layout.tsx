import type { Metadata, Viewport } from "next";
import { Gasoek_One, Rethink_Sans } from "next/font/google";
import { DESCRIPTION, NAME, TITLE } from "@/lib/about";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const display = Gasoek_One({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const body = Rethink_Sans({ subsets: ["latin"], variable: "--font-body" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: TITLE, template: `%s | ${NAME}` },
  description: DESCRIPTION,
  openGraph: { siteName: NAME, type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#8fdcc4" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-US" className={`${display.variable} ${body.variable}`}><body>{children}</body></html>;
}
