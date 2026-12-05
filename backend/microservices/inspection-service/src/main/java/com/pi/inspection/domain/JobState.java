package com.pi.inspection.domain;

import java.time.OffsetDateTime;
import java.util.List;

/** Immutable snapshot of an inspection job used by the workflow rules (SSOT A.9). */
public record JobState(
    String id,
    String propertyId,
    JobStatus status,
    PaymentStatus payment,
    OffsetDateTime scheduledAt,
    String inspectorId,
    List<QaFindingReview> qa,
    List<AuditEntry> audit) {

  public enum JobStatus { REQUESTED, SCHEDULED, IN_PROGRESS, SUBMITTED, QA_REVIEW, APPROVED, DELIVERED, CANCELLED }

  public enum PaymentStatus { PENDING, PAID, REFUND_PENDING, REFUNDED }

  public enum QaDecision { PENDING, APPROVED, CHANGES_REQUESTED }

  public record QaFindingReview(String findingId, String title, String severity, int evidenceCount, QaDecision decision, String note) {
    public QaFindingReview withDecision(QaDecision d, String n) {
      return new QaFindingReview(findingId, title, severity, evidenceCount, d, n);
    }
  }

  public record AuditEntry(OffsetDateTime at, String actor, String action) {}
}
