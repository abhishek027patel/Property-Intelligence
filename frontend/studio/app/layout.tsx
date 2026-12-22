import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
// Fonts are bundled from npm (@fontsource) and served by this app: no Google requests.
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";
import ErrorReporter from "@/components/error-reporter";

export const metadata: Metadata = {
  title: "Design Studio",
  description: "Describe the home you want and design it in a chat, on a real plan with real sizes.",
  icons: { icon: "/icon.svg" },
  // Not open to the public yet (SSOT 137.1).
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
