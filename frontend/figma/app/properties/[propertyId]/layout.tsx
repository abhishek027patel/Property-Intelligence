import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import WorkspaceShell from "@/components/workspace/workspace-shell";
import { getPropertyWorkspace } from "@/lib/services/property-service";
import { RemoteWorkspace } from "@/components/workspace/remote-workspace";
import { CUSTOMER_ACCOUNTS } from "@/lib/config";

export default async function PropertyLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ propertyId: string }>;
}) {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  if (!workspace) {
    // Customers' own reports load in the browser with their sign-in token.
    if (CUSTOMER_ACCOUNTS && /^PI-[A-Z]{3}-\d{4}-\d{6}$/.test(propertyId)) return <RemoteWorkspace propertyId={propertyId}>{children}</RemoteWorkspace>;
    notFound();
  }

  return <WorkspaceShell workspace={workspace}>{children}</WorkspaceShell>;
}
