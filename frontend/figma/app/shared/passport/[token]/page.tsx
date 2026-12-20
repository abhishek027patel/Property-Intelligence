import type { Metadata } from "next";
import SharedPassport from "@/components/shared/shared-passport";

/** A Passport someone shared with you (SSOT 130.11). Not indexed; the link's secret is never sent on as a referrer. */
export const metadata: Metadata = {
  title: "Shared Property Passport",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function SharedPassportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SharedPassport token={token} />;
}
