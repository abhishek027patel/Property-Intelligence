import type { Metadata } from "next";
import AccountCompare from "@/components/account/account-compare";
import "@/styles/account.css";

export const metadata: Metadata = { title: "Compare properties — Property Intelligence" };

export default function Page() {
  return <AccountCompare />;
}
