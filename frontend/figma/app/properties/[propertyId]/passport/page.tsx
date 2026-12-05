import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PassportView from "@/components/layers/passport-view";
import { getPropertyWorkspace } from "@/lib/services/property-service";

type Params = { params: Promise<{ propertyId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  return { title: workspace ? `Passport · ${workspace.property.title} — Property Intelligence` : "Property not found" };
}

export default async function Page({ params }: Params) {
  const { propertyId } = await params;
  const workspace = await getPropertyWorkspace(propertyId);
  if (!workspace) notFound();
  return (
    <PassportView
      property={workspace.property}
      events={workspace.records.passport}
      isSample={workspace.isSample}
      stats={[
        { label: "Systems assessed", value: `${workspace.report.systems.filter((s) => s.coverage === "ASSESSED").length} / ${workspace.report.systems.length}` },
        { label: "Evidence", value: `${workspace.report.evidenceCount} items` },
        { label: "Documents", value: `${workspace.report.documentCount} received` },
        { label: "Events", value: String(workspace.records.passport.length) },
        { label: "Inspections", value: String(workspace.records.passport.filter((e) => e.kind === "Inspection").length) },
        { label: "Warranties", value: String(workspace.records.passport.filter((e) => e.warranty && e.warranty !== "Not provided").length) },
      ]}
    />
  );
}
