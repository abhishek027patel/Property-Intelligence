import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
// Fonts are bundled from npm (@fontsource) and served by this app: no build-time or runtime Google requests.
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";
import SiteBanner from "@/components/site/site-banner";
import "@/styles/workspace.css";
import "@/styles/layers.css";
import "@/styles/motion.css";
import ErrorReporter from "@/components/site/error-reporter";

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
    <html lang="en-IN">
      <body>
        <ErrorReporter />
        <SiteBanner />
        {children}
      </body>
    </html>
  );
}
