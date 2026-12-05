import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "@/styles/workspace.css";
import "@/styles/layers.css";

// next/font downloads the fonts at build time and serves them from this app (no runtime Google request).
const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter", display: "swap" });
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Property Intelligence — Know the property before you commit",
  description:
    "Independent, evidence-backed Property Health Reports for resale home buyers in India: condition, documents, likely costs and what remains unknown.",
  icons: { icon: "/icon.svg" },
  robots: { index: false, follow: false }, // Pre-launch. Remove when the site goes live.
};

// Zoom stays enabled for accessibility (the v0 export disabled it).
export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#000000",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
