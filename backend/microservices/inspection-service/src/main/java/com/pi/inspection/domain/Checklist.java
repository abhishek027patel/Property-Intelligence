package com.pi.inspection.domain;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * A checklist version (packages/domain/src/checklists.ts). Timestamps stay ISO strings, exactly as the API sends them.
 * Published versions never change; jobs keep the version they were scheduled with.
 */
public record Checklist(String id, String family, int version, String title, Status status, List<Item> items, String author,
    String submittedAt, String approvedBy, String publishedAt, String changeNote) {

  public enum Status { DRAFT, IN_REVIEW, PUBLISHED, RETIRED }

  public record Item(String id, String category, String label, String guidance,
      @JsonInclude(JsonInclude.Include.NON_NULL) Measurement measurement, Taxonomy taxonomy) {}

  public record Measurement(String label, String unit) {}

  /** SSOT 23 fields for each defect category. */
  public record Taxonomy(String defectCategory, String typicalSeverity, String evidenceRequirement, String recommendedAction,
      String escalationCriteria, boolean professionalReview, boolean reinspection) {}

  Checklist with(Status nextStatus, String nextSubmittedAt, String nextApprovedBy, String nextPublishedAt) {
    return new Checklist(id, family, version, title, nextStatus, items, author, nextSubmittedAt, nextApprovedBy, nextPublishedAt, changeNote);
  }

  public Checklist edited(String nextTitle, List<Item> nextItems, String nextChangeNote) {
    return new Checklist(id, family, version, nextTitle, status, nextItems, author, submittedAt, approvedBy, publishedAt, nextChangeNote);
  }
}
