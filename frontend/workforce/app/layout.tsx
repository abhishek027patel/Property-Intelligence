import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
// Fonts are bundled from npm (@fontsource) and served by this app: no Google requests.
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";
import ErrorReporter from "@/components/shell/error-reporter";

export const metadata: Metadata = {
  title: "PI Workforce",
  description: "Internal operations, QA, inspector and admin tools for Property Intelligence.",
  icons: { icon: "/icon.svg" },
  // Internal tool: never indexed (SSOT 140.6).
  robots: { index: false, follow: false, nocache: true },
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
