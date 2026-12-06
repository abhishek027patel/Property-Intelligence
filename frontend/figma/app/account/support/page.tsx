import type { Metadata } from "next";
import MyCases from "@/components/account/my-cases";
import "@/styles/account.css";

export const metadata: Metadata = { title: "Help & requests — Property Intelligence" };

export default function SupportPage() {
  return <MyCases />;
}
