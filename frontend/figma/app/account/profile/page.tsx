import type { Metadata } from "next";
import AccountProfile from "@/components/account/account-profile";
import "@/styles/account.css";

export const metadata: Metadata = { title: "Profile — Property Intelligence" };

export default function Page() {
  return <AccountProfile />;
}
