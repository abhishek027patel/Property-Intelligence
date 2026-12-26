package com.pi.inspection.domain;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/** The draft QA turns into the customer's Property Health Report (ReportDraft in packages/domain/src/report.ts). */
public record ReportDraft(String jobId, String propertyId, String propertyTitle, String location, String inspectedOn, String decisionSignal,
    String summary, String nextSteps, String basis, List<DraftSystem> systems, List<DraftFinding> findings, int version, String updatedAt,
    String updatedBy) {

  public record DraftSystem(String system, String coverage, String note) {}

  /** Estimates are whole rupees; an estimate is not a quote. {@code estimateBasis} says how it was made. */
  public record DraftFinding(String id, String title, String system, String location, String summary, String severity, String confidenceBand,
      String confidenceBasis, String verification, boolean needsQuote, Integer estimateMin, Integer estimateMax,
      @JsonInclude(JsonInclude.Include.NON_NULL) String estimateBasis, String recommendation,
      String professionalReview, @JsonInclude(JsonInclude.Include.NON_NULL) String professional) {}

  public ReportDraft withContent(String nextInspectedOn, String nextDecisionSignal, String nextSummary, String nextNextSteps, String nextBasis,
      List<DraftSystem> nextSystems, List<DraftFinding> nextFindings, int nextVersion, String at, String by) {
    return new ReportDraft(jobId, propertyId, propertyTitle, location, nextInspectedOn, nextDecisionSignal, nextSummary, nextNextSteps, nextBasis,
        nextSystems, nextFindings, nextVersion, at, by);
  }

  public ReportDraft withSystems(List<DraftSystem> nextSystems) {
    return new ReportDraft(jobId, propertyId, propertyTitle, location, inspectedOn, decisionSignal, summary, nextSteps, basis, nextSystems,
        findings, version, updatedAt, updatedBy);
  }

  public ReportDraft withFindings(String nextInspectedOn, List<DraftFinding> nextFindings) {
    return new ReportDraft(jobId, propertyId, propertyTitle, location, nextInspectedOn, decisionSignal, summary, nextSteps, basis, systems,
        nextFindings, version, updatedAt, updatedBy);
  }
}
