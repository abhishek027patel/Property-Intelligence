import type { Metadata } from "next";
import AccountSearch from "@/components/account/account-search";
import "@/styles/account.css";

export const metadata: Metadata = { title: "Search — Property Intelligence" };

export default function Page() {
  return <AccountSearch />;
}
