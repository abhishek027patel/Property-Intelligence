import type { Metadata } from "next";
import { FlagshipProperty } from "@/components/figma/figma-prototype";
import "@/styles/home.css";
import "@/styles/figma-app.css";

export const metadata: Metadata = { title: "Sample property — Property Intelligence" };

/** Figma property workspace (Report, Evidence, Documents, Costs, Passport, Transform, Ask PI). Sample data for any ID. */
export default function PropertyPage() {
  return <FlagshipProperty />;
}
