package com.pi.inspection.domain;

import com.pi.inspection.domain.JobState.AuditEntry;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.domain.JobState.QaDecision;
import com.pi.inspection.domain.JobState.QaFindingReview;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Job workflow rules — a direct port of frontend/figma/lib/operations/workflow.ts with the same tests.
 * Payment before scheduling; every finding approved before report approval; cancel only before start;
 * cancelling a paid job creates a pending refund.
 */
public final class Workflow {
  private Workflow() {}

  public sealed interface Result permits Ok, Fail {}
  public record Ok(JobState job, String eventType) implements Result {}
  public record Fail(String reason) implements Result {}

  public static boolean qaComplete(JobState job) {
    return !job.qa().isEmpty() && job.qa().stream().allMatch(f -> f.decision() == QaDecision.APPROVED);
  }

  public static Result apply(JobState job, JobAction action, String actor, OffsetDateTime at) {
    return switch (action) {
      case JobAction.MarkPaid a -> job.payment() != PaymentStatus.PENDING
          ? new Fail("Payment is not pending.")
          : ok(job, actor, at, "Payment recorded", "PaymentCaptured", job.status(), PaymentStatus.PAID, job.scheduledAt(), job.inspectorId(), job.qa());

      case JobAction.Schedule a -> {
        if (job.status() != JobStatus.REQUESTED && job.status() != JobStatus.SCHEDULED) yield new Fail("Only requested or scheduled jobs can be (re)scheduled.");
        if (job.payment() != PaymentStatus.PAID) yield new Fail("Take payment before scheduling an inspection.");
        if (a.inspectorId() == null || a.inspectorId().isBlank()) yield new Fail("Choose an inspector.");
        if (a.scheduledAt() == null) yield new Fail("Choose a valid date and time.");
        if (a.scheduledAt().isBefore(at)) yield new Fail("The inspection time is in the past.");
        yield ok(job, actor, at, "Scheduled with " + a.inspectorId() + " for " + a.scheduledAt(), "InspectionScheduled",
            JobStatus.SCHEDULED, job.payment(), a.scheduledAt(), a.inspectorId(), job.qa());
      }

      case JobAction.Start a -> job.status() != JobStatus.SCHEDULED
          ? new Fail("Only scheduled jobs can start.")
          : status(job, actor, at, "Inspection started", "InspectionStarted", JobStatus.IN_PROGRESS);

      case JobAction.Submit a -> job.status() != JobStatus.IN_PROGRESS
          ? new Fail("Only jobs in progress can be submitted.")
          : status(job, actor, at, "Inspection submitted", "InspectionSubmitted", JobStatus.SUBMITTED);

      case JobAction.BeginQa a -> job.status() != JobStatus.SUBMITTED
          ? new Fail("QA starts after the inspector submits.")
          : ok(job, actor, at, "QA review started", "QaReviewStarted", JobStatus.QA_REVIEW, job.payment(), job.scheduledAt(), job.inspectorId(),
              job.qa().stream().map(f -> f.withDecision(QaDecision.PENDING, "")).toList());

      case JobAction.SetQa a -> {
        if (job.status() != JobStatus.QA_REVIEW) yield new Fail("Findings can only be reviewed during QA.");
        if (job.qa().stream().noneMatch(f -> f.findingId().equals(a.findingId()))) yield new Fail("Unknown finding.");
        String note = a.note() == null ? "" : a.note().trim();
        if (a.decision() == QaDecision.CHANGES_REQUESTED && note.isEmpty()) yield new Fail("Say what needs to change.");
        List<QaFindingReview> qa = job.qa().stream().map(f -> f.findingId().equals(a.findingId()) ? f.withDecision(a.decision(), note) : f).toList();
        yield ok(job, actor, at, "QA " + a.decision().name().toLowerCase().replace('_', ' ') + ": " + a.findingId(), "FindingReviewed",
            job.status(), job.payment(), job.scheduledAt(), job.inspectorId(), qa);
      }

      case JobAction.Approve a -> {
        if (job.status() != JobStatus.QA_REVIEW) yield new Fail("Only jobs in QA review can be approved.");
        if (!qaComplete(job)) yield new Fail("Approve every finding first.");
        yield status(job, actor, at, "Report approved", "ReportApproved", JobStatus.APPROVED);
      }

      case JobAction.ReturnToInspector a -> {
        if (job.status() != JobStatus.QA_REVIEW) yield new Fail("Only jobs in QA review can be returned.");
        if (job.qa().stream().noneMatch(f -> f.decision() == QaDecision.CHANGES_REQUESTED)) yield new Fail("Request changes on at least one finding first.");
        if (a.reason() == null || a.reason().isBlank()) yield new Fail("Add a reason for the inspector.");
        yield status(job, actor, at, "Returned to inspector: " + a.reason().trim(), "InspectionReturned", JobStatus.IN_PROGRESS);
      }

      case JobAction.Deliver a -> job.status() != JobStatus.APPROVED
          ? new Fail("Only approved reports can be delivered.")
          : status(job, actor, at, "Report delivered to customer", "ReportDelivered", JobStatus.DELIVERED);

      case JobAction.Cancel a -> {
        if (job.status() != JobStatus.REQUESTED && job.status() != JobStatus.SCHEDULED) yield new Fail("Jobs can only be cancelled before the inspection starts.");
        if (a.reason() == null || a.reason().isBlank()) yield new Fail("Add a cancellation reason.");
        PaymentStatus payment = job.payment() == PaymentStatus.PAID ? PaymentStatus.REFUND_PENDING : job.payment();
        yield ok(job, actor, at, "Cancelled: " + a.reason().trim(), "InspectionCancelled", JobStatus.CANCELLED, payment, job.scheduledAt(), job.inspectorId(), job.qa());
      }

      case JobAction.StartRefund a -> {
        if (job.payment() != PaymentStatus.PAID) yield new Fail("Only paid jobs can be refunded.");
        if (a.reason() == null || a.reason().isBlank()) yield new Fail("Add the reason for the refund.");
        yield ok(job, actor, at, "Refund approved: " + a.reason().trim(), "RefundStarted", job.status(), PaymentStatus.REFUND_PENDING, job.scheduledAt(), job.inspectorId(), job.qa());
      }

      case JobAction.MarkRefunded a -> job.payment() != PaymentStatus.REFUND_PENDING
          ? new Fail("No refund is pending.")
          : ok(job, actor, at, "Refund completed", "RefundCompleted", job.status(), PaymentStatus.REFUNDED, job.scheduledAt(), job.inspectorId(), job.qa());
    };
  }

  private static Result status(JobState job, String actor, OffsetDateTime at, String action, String event, JobStatus status) {
    return ok(job, actor, at, action, event, status, job.payment(), job.scheduledAt(), job.inspectorId(), job.qa());
  }

  private static Result ok(JobState job, String actor, OffsetDateTime at, String action, String event, JobStatus status, PaymentStatus payment,
      OffsetDateTime scheduledAt, String inspectorId, List<QaFindingReview> qa) {
    List<AuditEntry> audit = new ArrayList<>(job.audit());
    audit.add(new AuditEntry(at, actor, action));
    return new Ok(new JobState(job.id(), job.propertyId(), status, payment, scheduledAt, inspectorId, List.copyOf(qa), List.copyOf(audit)), event);
  }
}
