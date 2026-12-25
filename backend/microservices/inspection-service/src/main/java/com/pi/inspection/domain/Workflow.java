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
 * Job workflow rules — a direct port of packages/domain/src/job-workflow.ts with the same tests.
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
      case JobAction.MarkPaid a -> {
        if (job.payment() != PaymentStatus.PENDING) yield new Fail("Payment is not pending.");
        // The link can still be paid after a cancellation: the money is due back at once.
        if (job.status() == JobStatus.CANCELLED) {
          yield ok(job.with(PaymentStatus.REFUND_PENDING), actor, at, "Payment received after cancellation; refund due", "RefundStarted");
        }
        yield ok(job.with(PaymentStatus.PAID), actor, at, "Payment recorded", "PaymentCaptured");
      }

      case JobAction.Schedule a -> {
        if (job.status() != JobStatus.REQUESTED && job.status() != JobStatus.SCHEDULED) yield new Fail("Only requested or scheduled jobs can be (re)scheduled.");
        if (job.payment() != PaymentStatus.PAID) yield new Fail("Take payment before scheduling an inspection.");
        if (a.inspectorId() == null || a.inspectorId().isBlank()) yield new Fail("Choose an inspector.");
        if (a.scheduledAt() == null) yield new Fail("Choose a valid date and time.");
        if (a.scheduledAt().isBefore(at)) yield new Fail("The inspection time is in the past.");
        yield ok(job.with(JobStatus.SCHEDULED).withSlot(a.scheduledAt(), a.inspectorId()), actor, at,
            "Scheduled with " + a.inspectorId() + " for " + a.scheduledAt(), "InspectionScheduled");
      }

      case JobAction.Start a -> job.status() != JobStatus.SCHEDULED
          ? new Fail("Only scheduled jobs can start.")
          : ok(job.with(JobStatus.IN_PROGRESS), actor, at, "Inspection started", "InspectionStarted");

      case JobAction.Submit a -> job.status() != JobStatus.IN_PROGRESS
          ? new Fail("Only jobs in progress can be submitted.")
          : ok(job.with(JobStatus.SUBMITTED).withReturned(null), actor, at, "Inspection submitted", "InspectionSubmitted");

      case JobAction.BeginQa a -> job.status() != JobStatus.SUBMITTED
          ? new Fail("QA starts after the inspector submits.")
          : ok(job.with(JobStatus.QA_REVIEW).withQa(job.qa().stream().map(f -> f.withDecision(QaDecision.PENDING, "")).toList()), actor, at,
              "QA review started", "QaReviewStarted");

      case JobAction.SetQa a -> {
        if (job.status() != JobStatus.QA_REVIEW) yield new Fail("Findings can only be reviewed during QA.");
        if (job.qa().stream().noneMatch(f -> f.findingId().equals(a.findingId()))) yield new Fail("Unknown finding.");
        String note = a.note() == null ? "" : a.note().trim();
        if (a.decision() == QaDecision.CHANGES_REQUESTED && note.isEmpty()) yield new Fail("Say what needs to change.");
        List<QaFindingReview> qa = job.qa().stream().map(f -> f.findingId().equals(a.findingId()) ? f.withDecision(a.decision(), note) : f).toList();
        yield ok(job.withQa(qa), actor, at, "QA " + a.decision().name().toLowerCase().replace('_', ' ') + ": " + a.findingId(), "FindingReviewed");
      }

      case JobAction.Approve a -> {
        if (job.status() != JobStatus.QA_REVIEW) yield new Fail("Only jobs in QA review can be approved.");
        if (!qaComplete(job)) yield new Fail("Approve every finding first.");
        yield ok(job.with(JobStatus.APPROVED), actor, at, "Report approved", "ReportApproved");
      }

      case JobAction.ReturnToInspector a -> {
        if (job.status() != JobStatus.QA_REVIEW) yield new Fail("Only jobs in QA review can be returned.");
        if (job.qa().stream().noneMatch(f -> f.decision() == QaDecision.CHANGES_REQUESTED)) yield new Fail("Request changes on at least one finding first.");
        if (a.reason() == null || a.reason().isBlank()) yield new Fail("Add a reason for the inspector.");
        yield ok(job.with(JobStatus.IN_PROGRESS).withReturned(new JobState.Returned(at, a.reason().trim())), actor, at,
            "Returned to inspector: " + a.reason().trim(), "InspectionReturned");
      }

      case JobAction.Deliver a -> job.status() != JobStatus.APPROVED
          ? new Fail("Only approved reports can be delivered.")
          : ok(job.with(JobStatus.DELIVERED), actor, at, "Report delivered to customer", "ReportDelivered");

      case JobAction.Cancel a -> {
        if (job.status() != JobStatus.REQUESTED && job.status() != JobStatus.SCHEDULED) yield new Fail("Jobs can only be cancelled before the inspection starts.");
        if (a.reason() == null || a.reason().isBlank()) yield new Fail("Add a cancellation reason.");
        JobState next = job.payment() == PaymentStatus.PAID ? job.with(PaymentStatus.REFUND_PENDING) : job;
        yield ok(next.with(JobStatus.CANCELLED), actor, at, "Cancelled: " + a.reason().trim(), "InspectionCancelled");
      }

      case JobAction.StartRefund a -> {
        if (job.payment() != PaymentStatus.PAID) yield new Fail("Only paid jobs can be refunded.");
        if (a.reason() == null || a.reason().isBlank()) yield new Fail("Add the reason for the refund.");
        yield ok(job.with(PaymentStatus.REFUND_PENDING), actor, at, "Refund approved: " + a.reason().trim(), "RefundStarted");
      }

      case JobAction.MarkRefunded a -> job.payment() != PaymentStatus.REFUND_PENDING
          ? new Fail("No refund is pending.")
          : ok(job.with(PaymentStatus.REFUNDED), actor, at, "Refund completed", "RefundCompleted");
    };
  }

  private static Result ok(JobState next, String actor, OffsetDateTime at, String action, String event) {
    List<AuditEntry> audit = new ArrayList<>(next.audit());
    audit.add(new AuditEntry(at, actor, action));
    return new Ok(next.withAudit(audit), event);
  }
}
