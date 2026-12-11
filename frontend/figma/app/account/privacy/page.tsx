import type { Metadata } from "next";
import MyPrivacyPage from "@/components/account/my-privacy";
import "@/styles/account.css";

export const metadata: Metadata = { title: "Privacy & data — Property Intelligence" };

export default function PrivacySettingsPage() {
  return <MyPrivacyPage />;
}
