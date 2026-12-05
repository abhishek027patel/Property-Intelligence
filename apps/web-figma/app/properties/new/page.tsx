import type { Metadata } from "next";
import { IntakeApp } from "@/components/figma/figma-prototype";
import "@/styles/home.css";
import "@/styles/figma-app.css";

export const metadata: Metadata = { title: "Add a property — Property Intelligence" };

/** Figma 6-step intake (SSOT Phase 3). Prefills step 1 with text typed on the homepage. */
export default async function NewPropertyPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string | string[] }>;
}) {
  const { source } = await searchParams;
  const initialSource = typeof source === "string" ? source.slice(0, 500) : "";
  return <IntakeApp initialSource={initialSource} />;
}
