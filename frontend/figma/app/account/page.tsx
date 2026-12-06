import type { Metadata } from "next";
import MyProperties from "@/components/account/my-properties";
import "@/styles/account.css";

export const metadata: Metadata = { title: "My properties — Property Intelligence" };

export default function AccountPage() {
  return <MyProperties />;
}
