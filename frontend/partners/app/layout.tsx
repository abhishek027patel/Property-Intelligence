import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
// Fonts are bundled from npm (@fontsource) and served by this app: no Google requests.
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";
import ErrorReporter from "@/components/error-reporter";

export const metadata: Metadata = {
  title: "Property Intelligence · Partners",
  description: "Quote requests, quotes and projects for vendors working with Property Intelligence customers.",
  icons: { icon: "/icon.svg" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { colorScheme: "dark", themeColor: "#000000" };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en-IN">
      <body>
        <ErrorReporter />
        {children}
      </body>
    </html>
  );
}
