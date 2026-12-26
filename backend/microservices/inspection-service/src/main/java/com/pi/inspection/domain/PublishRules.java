package com.pi.inspection.domain;

import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;
import com.pi.inspection.domain.ReportDraft.DraftFinding;
import com.pi.inspection.domain.ReportDraft.DraftSystem;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * Publishing an approved report to the customer's workspace (packages/domain/src/publish.ts). Everything shown comes from
 * the QA-approved draft and the stored evidence: nothing is invented and nothing is marked AI. The result is the workspace
 * JSON exactly as the API returns it. Checked against packages/domain/test/vectors/publish.json.
 */
public final class PublishRules {
  private PublishRules() {}

  private static final JsonNodeFactory JSON = JsonNodeFactory.instance;
  private static final Map<String, Integer> SEVERITY_ORDER = Map.of("CRITICAL", 0, "HIGH", 1, "MEDIUM", 2, "LOW", 3);
  private static final List<String> BAND_ORDER = List.of("LOW", "MEDIUM", "HIGH");

  public record PropertySummary(String id, String title, String location, String type) {}

  public record StoredEvidence(String id, String checklistItemId, String fileName, String capturedAt, String capturedBy, String contentType) {
    /** Inspection videos are their own kind, so every viewer shows a player instead of an image. */
    String kind() { return contentType != null && contentType.startsWith("video/") ? "VIDEO" : "PHOTO"; }
  }

  /** Report findings started from the inspection carry the checklist item in their id (F-item); its photos belong to it. */
  public static String findingIdForChecklistItem(String checklistItemId) {
    return "F-" + checklistItemId;
  }

  private static boolean priced(DraftFinding f) {
    return !f.needsQuote() && f.estimateMin() != null && f.estimateMax() != null;
  }

  private static String lowest(String a, String b) {
    return BAND_ORDER.indexOf(b) < BAND_ORDER.indexOf(a) ? b : a;
  }

  /** Overall confidence: never higher than the weakest finding, and capped by how much was assessed. */
  public static ObjectNode overallConfidence(ReportDraft d) {
    long assessed = d.systems().stream().filter(s -> "ASSESSED".equals(s.coverage())).count();
    long unassessed = d.systems().stream().filter(s -> "NOT_ASSESSED".equals(s.coverage()) || "NOT_ACCESSIBLE".equals(s.coverage())).count();
    String band = unassessed > 0 ? "LOW" : assessed == d.systems().size() ? "HIGH" : "MEDIUM";
    String weakest = "HIGH";
    for (DraftFinding f : d.findings()) {
      band = lowest(band, f.confidenceBand());
      weakest = lowest(weakest, f.confidenceBand());
    }
    String basis = assessed + " of " + d.systems().size() + " systems fully assessed"
        + (d.findings().isEmpty() ? "" : "; lowest finding confidence " + weakest.toLowerCase()) + ". Reviewed by QA.";
    return JSON.objectNode().put("band", band).put("basis", basis);
  }

  /** {@code corrections}: what changed in a report corrected after delivery. */
  public static ObjectNode publishWorkspace(ReportDraft draft, PropertySummary property, List<StoredEvidence> evidence, String deliveredAt,
      String inspectorLabel, List<ReportCorrection.Corrected> corrections) {
    List<DraftFinding> pricedFindings = draft.findings().stream().filter(PublishRules::priced).toList();
    int needQuote = draft.findings().size() - pricedFindings.size();
    int min = pricedFindings.stream().mapToInt(DraftFinding::estimateMin).sum();
    int max = pricedFindings.stream().mapToInt(DraftFinding::estimateMax).sum();
    ObjectNode total = JSON.objectNode().put("min", pricedFindings.isEmpty() ? 0 : min).put("max", pricedFindings.isEmpty() ? 0 : max);
    List<DraftFinding> sorted = new ArrayList<>(draft.findings());
    sorted.sort(Comparator.comparingInt(f -> SEVERITY_ORDER.get(f.severity())));

    ArrayNode findings = JSON.arrayNode();
    for (DraftFinding f : sorted) {
      ObjectNode n = findings.addObject().put("id", f.id()).put("title", f.title()).put("system", f.system()).put("location", f.location())
          .put("summary", f.summary()).put("severity", f.severity());
      n.set("confidence", JSON.objectNode().put("band", f.confidenceBand()).put("basis", f.confidenceBasis()));
      n.put("verification", f.verification()).put("issue", "ISSUE_IDENTIFIED");
      n.set("estimate", priced(f) ? JSON.objectNode().put("min", f.estimateMin()).put("max", f.estimateMax()) : JSON.nullNode());
      if (priced(f) && f.estimateBasis() != null && !f.estimateBasis().isBlank()) n.put("estimateBasis", f.estimateBasis().trim());
      n.put("professionalReview", f.professionalReview()).put("recommendation", f.recommendation());
      ArrayNode photos = n.putArray("evidence");
      for (StoredEvidence e : evidence) {
        if (!findingIdForChecklistItem(e.checklistItemId()).equals(f.id())) continue;
        photos.addObject().put("id", e.id()).put("kind", e.kind()).put("caption", e.fileName()).put("capturedAt", e.capturedAt())
            .put("capturedBy", e.capturedBy()).put("verification", "EVIDENCE_RECORDED").put("contentPath", "/v1/evidence/" + e.id() + "/content");
      }
      ArrayNode chain = n.putArray("conclusionChain");
      chain.addObject().put("label", "Observation").put("text", f.summary());
      chain.addObject().put("label", "Finding").put("text", f.title());
      if ("COMPLETED".equals(f.professionalReview()) && f.professional() != null && !f.professional().isBlank()) {
        chain.addObject().put("label", "Professional review").put("text", f.professional().trim());
      }
      chain.addObject().put("label", "Source").put("text", "Inspection on " + (draft.inspectedOn() == null ? "the inspection date" : draft.inspectedOn())
          + ", QA-approved report version " + draft.version());
    }

    ArrayNode systems = JSON.arrayNode();
    for (DraftSystem s : draft.systems()) {
      long issues = draft.findings().stream().filter(f -> f.system().equals(s.system())).count();
      String coverage = s.coverage() == null ? "NOT_ASSESSED" : s.coverage();
      systems.addObject().put("system", s.system()).put("coverage", coverage).put("issueCount", (int) issues).put("note", s.note())
          .put("tone", issues > 0 ? "warn" : "ASSESSED".equals(coverage) ? "good" : "blue");
    }

    ArrayNode actions = JSON.arrayNode();
    int order = 0;
    for (DraftFinding f : sorted) {
      if (f.recommendation().trim().isEmpty()) continue;
      actions.addObject().put("order", ++order).put("title", f.recommendation())
          .put("timing", "REQUIRED".equals(f.professionalReview()) ? "Before commitment" : "Plan").put("type", "Recommendation");
    }

    ArrayNode costLines = JSON.arrayNode();
    for (DraftFinding f : pricedFindings) {
      ObjectNode line = costLines.addObject().put("label", f.title());
      line.set("range", JSON.objectNode().put("min", f.estimateMin()).put("max", f.estimateMax()));
      line.put("source", "PLATFORM_ESTIMATE").put("findingId", f.id()).put("timing",
          "REQUIRED".equals(f.professionalReview()) ? "Before commitment" : "LOW".equals(f.severity()) ? "Within 6 months" : "Before occupancy");
    }

    ArrayNode evidenceRecords = JSON.arrayNode();
    for (StoredEvidence e : evidence) {
      String findingId = findingIdForChecklistItem(e.checklistItemId());
      boolean related = draft.findings().stream().anyMatch(f -> f.id().equals(findingId));
      ObjectNode r = evidenceRecords.addObject().put("id", e.id()).put("kind", e.kind()).put("caption", e.fileName()).put("capturedAt", e.capturedAt())
          .put("capturedBy", e.capturedBy()).put("verification", "EVIDENCE_RECORDED").put("location", "Checklist item " + e.checklistItemId());
      if (related) r.put("relatedFindingId", findingId);
      else r.putNull("relatedFindingId");
      r.put("contentPath", "/v1/evidence/" + e.id() + "/content");
    }

    String day = deliveredAt.substring(0, 10);
    ArrayNode passport = JSON.arrayNode();
    if (draft.inspectedOn() != null) passportEvent(passport, "PE-" + draft.jobId() + "-I", draft.inspectedOn(), "Pre-purchase inspection", "Inspection", inspectorLabel, evidence.size());
    passportEvent(passport, "PE-" + draft.jobId() + "-R", day, "Property Health Report delivered", "Report", "Property Intelligence", evidence.size());
    if (!corrections.isEmpty()) {
      ArrayNode beside = ((ObjectNode) passport.get(passport.size() - 1)).putArray("corrections");
      corrections.forEach(c -> beside.addObject().put("acceptedAt", c.at()).put("text", c.text()));
    }

    ObjectNode workspace = JSON.objectNode();
    workspace.set("property", JSON.objectNode().put("id", property.id()).put("title", property.title()).put("location", property.location())
        .put("type", property.type()));
    workspace.put("isSample", false).put("lastUpdated", corrections.isEmpty() ? deliveredAt : corrections.getLast().at());

    ObjectNode report = workspace.putObject("report").put("issuedAt", day).put("reviewerLabel", "Inspected on site · reviewed by QA");
    report.set("confidence", overallConfidence(draft));
    report.put("evidenceCount", evidence.size()).put("documentCount", 0).put("sourceCount", evidence.size())
        .put("decisionSignal", draft.decisionSignal()).put("decisionDetail", draft.summary());
    ArrayNode points = report.putArray("decisionPoints");
    sorted.stream().filter(f -> "CRITICAL".equals(f.severity()) || "HIGH".equals(f.severity()) || "REQUIRED".equals(f.professionalReview()))
        .forEach(f -> points.add(f.title()));
    report.put("whatWeKnow", draft.summary()).put("nextSteps", draft.nextSteps());
    report.set("remediation", total.deepCopy());
    report.put("remediationNote", "Sum of platform estimates for " + pricedFindings.size() + " finding" + (pricedFindings.size() == 1 ? "" : "s")
        + (needQuote > 0 ? "; " + needQuote + " need" + (needQuote == 1 ? "s" : "") + " a vendor quote and " + (needQuote == 1 ? "is" : "are") + " not included" : "")
        + ". An estimate is not a quote.");
    report.putNull("aiSynthesis");
    report.set("systems", systems);
    report.set("findings", findings);
    report.set("actions", actions);
    report.put("basis", draft.basis());
    if (!corrections.isEmpty()) {
      ArrayNode notes = report.putArray("corrections");
      corrections.forEach(c -> notes.addObject().put("at", c.at()).put("version", c.version()).put("text", c.text()));
    }

    ObjectNode records = workspace.putObject("records");
    records.set("evidence", evidenceRecords);
    records.putArray("documents");
    records.putArray("missingDocuments");
    ObjectNode costs = records.putObject("costs");
    costs.set("lines", costLines);
    costs.putArray("ownership");
    costs.putArray("excluded").add("Concealed conditions not visible during inspection").add("Taxes and scope changes").add("Items needing a vendor quote");
    ObjectNode negotiation = costs.putObject("negotiation");
    negotiation.putNull("askingPrice");
    negotiation.set("remediation", total.deepCopy());
    negotiation.putNull("comparableCount");
    negotiation.putNull("comparableRange");
    negotiation.putNull("indicativeRange");
    negotiation.set("confidence", JSON.objectNode().put("band", "LOW").put("basis", "No asking price or comparable sales provided"));
    ArrayNode discussion = negotiation.putArray("discussionPoints");
    sorted.stream().filter(f -> !f.needsQuote() && f.estimateMin() != null).limit(3).forEach(f -> discussion.add(f.title() + " (" + f.id() + ")"));
    costs.put("estimateDate", day);
    records.set("passport", passport);
    records.putArray("transformations");
    records.putArray("assistant");
    return workspace;
  }

  private static void passportEvent(ArrayNode passport, String id, String date, String title, String kind, String provider, int evidenceCount) {
    ObjectNode e = passport.addObject().put("id", id).put("date", date).put("title", title).put("kind", kind)
        .put("verification", "INSPECTOR_OBSERVED").put("provider", provider);
    e.putNull("actualCost");
    e.putArray("documents");
    e.put("evidenceCount", evidenceCount);
    e.putNull("warranty");
  }
}
