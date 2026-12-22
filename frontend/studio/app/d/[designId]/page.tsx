import type { Metadata } from "next";
import Workspace from "@/components/workspace";

export const metadata: Metadata = { title: "Design · Design Studio" };

export default async function Page({ params }: { params: Promise<{ designId: string }> }) {
  return <Workspace designId={(await params).designId} />;
}
