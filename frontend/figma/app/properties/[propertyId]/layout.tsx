import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import WorkspaceShell from "@/components/workspace/workspace-shell";
import { getPropertyWorkspace } from "@/lib/services/property-service";

export default async function PropertyLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ propertyId: string }>;
}) {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  if (!workspace) notFound();

  return <WorkspaceShell workspace={workspace}>{children}</WorkspaceShell>;
}
