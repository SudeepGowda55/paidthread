import type { Metadata, Viewport } from "next";
import { Cormorant, Epilogue, Ubuntu_Sans_Mono } from "next/font/google";
import "./globals.css";
import { OG_IMAGE, SITE } from "@/lib/site";

const cormorant = Cormorant({ subsets: ["latin"], weight: ["400", "500", "600"], style: ["normal", "italic"], variable: "--font-cormorant" });
const epilogue = Epilogue({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-epilogue" });
const mono = Ubuntu_Sans_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-ubuntu-mono" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name} · ${SITE.tagline}`, template: `%s · ${SITE.name}` },
  description: SITE.description,
  alternates: { canonical: "/" },
  openGraph: { title: `${SITE.name} · ${SITE.tagline}`, description: SITE.description, url: "/", siteName: SITE.name, type: "website", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: `${SITE.name} · ${SITE.tagline}`, description: SITE.description, images: [OG_IMAGE.url] },
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#eef0f5" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${cormorant.variable} ${epilogue.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
