import type { Metadata } from "next";
import { IntakeApp } from "@/components/intake/intake-flow";
import BookPage from "@/components/account/book-page";
import "@/styles/account.css";
import "@/styles/home.css";
import "@/styles/intake.css";

export const metadata: Metadata = { title: "Add a property — Property Intelligence" };

/** 6-step property intake (SSOT Phase 3). Prefills step 1 with text typed on the homepage. */
export default async function NewPropertyPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string | string[]; book?: string | string[] }>;
}) {
  const { source, book } = await searchParams;
  if (typeof book === "string" && /^PI-[A-Z]{3}-\d{4}-\d{6}$/.test(book)) return <BookPage propertyId={book} />;
  const initialSource = typeof source === "string" ? source.slice(0, 500) : "";
  return <IntakeApp initialSource={initialSource} />;
}
