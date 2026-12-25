import type { PropertyWorkspace } from "@pi/domain/property";
import { withDecision } from "@pi/domain/decision";
import { sampleDecision } from "@pi/domain/sample-decision";
import AssistantView from "@/components/layers/assistant-view";
import CostsView from "@/components/layers/costs-view";
import DecisionPanel from "@/components/layers/decision-panel";
import DocumentsView from "@/components/layers/documents-view";
import EvidenceView from "@/components/layers/evidence-view";
import PassportView from "@/components/layers/passport-view";
import TransformView from "@/components/layers/transform-view";
import VendorQuotes from "@/components/layers/vendor-quotes";
import ReportView from "@/components/report/report-view";

export type SectionName = "report" | "evidence" | "documents" | "costs" | "passport" | "transform" | "assistant";

/** One place that maps a workspace to each section, used for the sample (server) and customer reports (browser). */
export function renderSection(section: SectionName, workspace: PropertyWorkspace, options: { onChanged?: () => void } = {}) {
  switch (section) {
    case "report":
      return <ReportView report={workspace.report} isSample={workspace.isSample} propertyId={workspace.property.id} />;
    case "evidence":
      return <EvidenceView evidence={workspace.records.evidence} totalCount={workspace.report.evidenceCount} />;
    case "documents":
      return <DocumentsView documents={workspace.records.documents} missing={workspace.records.missingDocuments} totalCount={workspace.report.documentCount} />;
    case "costs":
      return (
        <CostsView
          costs={workspace.isSample ? withDecision(workspace.records.costs, sampleDecision(workspace)) : workspace.records.costs}
          isSample={workspace.isSample}
          quotes={<VendorQuotes propertyId={workspace.property.id} findings={workspace.report.findings} isSample={workspace.isSample} />}
          decision={<DecisionPanel workspace={workspace} {...(options.onChanged ? { onChanged: options.onChanged } : {})} />}
        />
      );
    case "transform":
      return <TransformView scopes={workspace.records.transformations} />;
    case "assistant":
      return <AssistantView propertyId={workspace.property.id} answers={workspace.records.assistant} />;
    case "passport":
      return (
        <PassportView
          property={workspace.property}
          events={workspace.records.passport}
          isSample={workspace.isSample}
          documents={workspace.records.documents}
          {...(options.onChanged ? { onChanged: options.onChanged } : {})}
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
}
