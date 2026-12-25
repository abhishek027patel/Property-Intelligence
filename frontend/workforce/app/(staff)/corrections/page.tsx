import type { Metadata } from "next";
import CorrectionsList from "@/components/corrections/corrections-list";

export const metadata: Metadata = { title: "Report corrections — Workforce" };

export default function Page() {
  return <CorrectionsList />;
}
