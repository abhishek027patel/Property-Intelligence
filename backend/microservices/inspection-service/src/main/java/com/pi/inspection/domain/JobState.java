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
    List<AuditEntry> audit,
    /** Set while the inspection is back with the inspector after QA; null once it is submitted again. */
    Returned returned) {

  public enum JobStatus { REQUESTED, SCHEDULED, IN_PROGRESS, SUBMITTED, QA_REVIEW, APPROVED, DELIVERED, CANCELLED }

  public enum PaymentStatus { PENDING, PAID, REFUND_PENDING, REFUNDED }

  public enum QaDecision { PENDING, APPROVED, CHANGES_REQUESTED }

  public record QaFindingReview(String findingId, String title, String severity, int evidenceCount, QaDecision decision, String note) {
    public QaFindingReview withDecision(QaDecision d, String n) {
      return new QaFindingReview(findingId, title, severity, evidenceCount, d, n);
    }
  }

  public record AuditEntry(OffsetDateTime at, String actor, String action) {}

  public record Returned(OffsetDateTime at, String reason) {}

  JobState with(JobStatus nextStatus) {
    return new JobState(id, propertyId, nextStatus, payment, scheduledAt, inspectorId, qa, audit, returned);
  }

  JobState with(PaymentStatus nextPayment) {
    return new JobState(id, propertyId, status, nextPayment, scheduledAt, inspectorId, qa, audit, returned);
  }

  JobState withSlot(OffsetDateTime at, String inspector) {
    return new JobState(id, propertyId, status, payment, at, inspector, qa, audit, returned);
  }

  JobState withQa(List<QaFindingReview> next) {
    return new JobState(id, propertyId, status, payment, scheduledAt, inspectorId, List.copyOf(next), audit, returned);
  }

  JobState withReturned(Returned next) {
    return new JobState(id, propertyId, status, payment, scheduledAt, inspectorId, qa, audit, next);
  }

  JobState withAudit(List<AuditEntry> next) {
    return new JobState(id, propertyId, status, payment, scheduledAt, inspectorId, qa, List.copyOf(next), returned);
  }
}
