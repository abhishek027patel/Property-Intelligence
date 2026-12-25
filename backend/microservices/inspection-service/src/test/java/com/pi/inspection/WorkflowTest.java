package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.domain.JobState.QaDecision;
import com.pi.inspection.domain.JobState.QaFindingReview;
import com.pi.inspection.domain.Workflow;
import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Same cases as frontend/figma/lib/operations/workflow.test.ts. */
class WorkflowTest {
  private static final OffsetDateTime NOW = OffsetDateTime.parse("2026-01-10T09:00:00+05:30");
  private static final OffsetDateTime LATER = OffsetDateTime.parse("2026-01-18T10:00:00+05:30");

  private static JobState job(JobStatus status, PaymentStatus payment) {
    return new JobState("J1", "P1", status, payment, null, null,
        List.of(new QaFindingReview("F1", "Damp", "MEDIUM", 3, QaDecision.PENDING, ""),
            new QaFindingReview("F2", "Panel", "LOW", 2, QaDecision.PENDING, "")),
        List.of(), null);
  }

  private static JobState ok(Workflow.Result r) {
    assertThat(r).isInstanceOf(Workflow.Ok.class);
    return ((Workflow.Ok) r).job();
  }

  @Test
  void cannotScheduleBeforePayment() {
    assertThat(Workflow.apply(job(JobStatus.REQUESTED, PaymentStatus.PENDING), new JobAction.Schedule("I1", LATER), "ops", NOW))
        .isInstanceOf(Workflow.Fail.class);
  }

  @Test
  void schedulingNeedsInspectorAndFutureTime() {
    JobState paid = ok(Workflow.apply(job(JobStatus.REQUESTED, PaymentStatus.PENDING), new JobAction.MarkPaid(), "ops", NOW));
    assertThat(Workflow.apply(paid, new JobAction.Schedule("", LATER), "ops", NOW)).isInstanceOf(Workflow.Fail.class);
    assertThat(Workflow.apply(paid, new JobAction.Schedule("I1", NOW.minusDays(1)), "ops", NOW)).isInstanceOf(Workflow.Fail.class);
    JobState scheduled = ok(Workflow.apply(paid, new JobAction.Schedule("I1", LATER), "ops", NOW));
    assertThat(scheduled.status()).isEqualTo(JobStatus.SCHEDULED);
    assertThat(scheduled.audit()).hasSize(2);
  }

  @Test
  void happyPathToDelivery() {
    JobState j = ok(Workflow.apply(job(JobStatus.REQUESTED, PaymentStatus.PENDING), new JobAction.MarkPaid(), "ops", NOW));
    j = ok(Workflow.apply(j, new JobAction.Schedule("I1", LATER), "ops", NOW));
    j = ok(Workflow.apply(j, new JobAction.Start(), "inspector", LATER));
    j = ok(Workflow.apply(j, new JobAction.Submit(), "inspector", LATER));
    j = ok(Workflow.apply(j, new JobAction.BeginQa(), "qa", LATER));
    assertThat(Workflow.apply(j, new JobAction.Approve(), "qa", LATER)).isInstanceOf(Workflow.Fail.class);
    j = ok(Workflow.apply(j, new JobAction.SetQa("F1", QaDecision.APPROVED, ""), "qa", LATER));
    j = ok(Workflow.apply(j, new JobAction.SetQa("F2", QaDecision.APPROVED, ""), "qa", LATER));
    assertThat(Workflow.qaComplete(j)).isTrue();
    j = ok(Workflow.apply(j, new JobAction.Approve(), "qa", LATER));
    j = ok(Workflow.apply(j, new JobAction.Deliver(), "ops", LATER));
    assertThat(j.status()).isEqualTo(JobStatus.DELIVERED);
    assertThat(j.audit()).hasSize(9);
  }

  @Test
  void requestingChangesNeedsANoteAndSendsTheJobBack() {
    JobState j = job(JobStatus.QA_REVIEW, PaymentStatus.PAID);
    assertThat(Workflow.apply(j, new JobAction.SetQa("F1", QaDecision.CHANGES_REQUESTED, " "), "qa", NOW)).isInstanceOf(Workflow.Fail.class);
    assertThat(Workflow.apply(j, new JobAction.ReturnToInspector("Retake photos"), "qa", NOW)).isInstanceOf(Workflow.Fail.class);
    j = ok(Workflow.apply(j, new JobAction.SetQa("F1", QaDecision.CHANGES_REQUESTED, "Photo is blurred"), "qa", NOW));
    j = ok(Workflow.apply(j, new JobAction.ReturnToInspector("Retake photos"), "qa", NOW));
    assertThat(j.status()).isEqualTo(JobStatus.IN_PROGRESS);
    assertThat(j.returned()).isEqualTo(new JobState.Returned(NOW, "Retake photos"));
    assertThat(ok(Workflow.apply(j, new JobAction.Submit(), "inspector", LATER)).returned()).isNull();
  }

  @Test
  void aPaymentAfterACancellationIsDueBackAtOnce() {
    JobState paid = ok(Workflow.apply(job(JobStatus.CANCELLED, PaymentStatus.PENDING), new JobAction.MarkPaid(), "razorpay-webhook", NOW));
    assertThat(paid.payment()).isEqualTo(PaymentStatus.REFUND_PENDING);
    assertThat(paid.status()).isEqualTo(JobStatus.CANCELLED);
  }

  @Test
  void aDisputeRefundNeedsAPaidJobAndAReason() {
    assertThat(Workflow.apply(job(JobStatus.DELIVERED, PaymentStatus.PENDING), new JobAction.StartRefund("Dispute CASE-1"), "QA", NOW))
        .isEqualTo(new Workflow.Fail("Only paid jobs can be refunded."));
    assertThat(Workflow.apply(job(JobStatus.DELIVERED, PaymentStatus.PAID), new JobAction.StartRefund(" "), "QA", NOW))
        .isEqualTo(new Workflow.Fail("Add the reason for the refund."));
    Workflow.Ok done = (Workflow.Ok) Workflow.apply(job(JobStatus.DELIVERED, PaymentStatus.PAID), new JobAction.StartRefund("Dispute CASE-1"), "QA", NOW);
    assertThat(done.job().payment()).isEqualTo(PaymentStatus.REFUND_PENDING);
    assertThat(done.job().status()).isEqualTo(JobStatus.DELIVERED);
    assertThat(done.eventType()).isEqualTo("RefundStarted");
  }

  @Test
  void cancellingAPaidJobCreatesAPendingRefund() {
    JobState paid = ok(Workflow.apply(job(JobStatus.REQUESTED, PaymentStatus.PENDING), new JobAction.MarkPaid(), "ops", NOW));
    assertThat(Workflow.apply(paid, new JobAction.Cancel(""), "ops", NOW)).isInstanceOf(Workflow.Fail.class);
    JobState cancelled = ok(Workflow.apply(paid, new JobAction.Cancel("Buyer withdrew"), "ops", NOW));
    assertThat(cancelled.status()).isEqualTo(JobStatus.CANCELLED);
    assertThat(cancelled.payment()).isEqualTo(PaymentStatus.REFUND_PENDING);
    assertThat(ok(Workflow.apply(cancelled, new JobAction.MarkRefunded(), "ops", NOW)).payment()).isEqualTo(PaymentStatus.REFUNDED);
  }

  @Test
  void cannotCancelOnceStarted() {
    assertThat(Workflow.apply(job(JobStatus.IN_PROGRESS, PaymentStatus.PAID), new JobAction.Cancel("x"), "ops", NOW))
        .isInstanceOf(Workflow.Fail.class);
  }
}
