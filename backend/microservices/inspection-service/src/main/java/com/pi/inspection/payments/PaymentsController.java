package com.pi.inspection.payments;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.JobService;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.domain.PaymentRules;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Payments and refunds for staff (SSOT 140.4, 140.8): manual records with method and reference, and the job's payment
 * status moves with them in the same transaction. Same API and rules as the monolith's payments module.
 */
@RestController
public class PaymentsController {
  private final PaymentRecordRepository payments;
  private final InspectionJobRepository jobs;
  private final JobService jobService;
  private final PaymentEvents events;

  public PaymentsController(PaymentRecordRepository payments, InspectionJobRepository jobs, JobService jobService, PaymentEvents events) {
    this.payments = payments;
    this.jobs = jobs;
    this.jobService = jobService;
    this.events = events;
  }

  /** Same limits as recordSchema in the monolith. */
  public record RecordRequest(@NotNull @Size(min = 1, max = 40) String jobId, @NotNull @Pattern(regexp = "PAYMENT|REFUND") String kind,
      @NotNull @Positive @Max(10_000_000) Integer amountInr, @NotNull @Pattern(regexp = "UPI|BANK_TRANSFER|CARD|CASH|GATEWAY") String method,
      @NotNull @Size(min = 3, max = 120) @Pattern(regexp = "(?s)\\s*\\S.*\\S\\s*") String reference, @Size(max = 1000) String note) {}

  public record Recorded(PaymentRecord record, InspectionJob job) {}

  public record Reconciliation(String jobId, int priceInr, String payment, int receivedInr, int refundedInr, int records, boolean matches,
      String review) {}

  /** Most rows the payment screens get at once. */
  private static final int SHOWN = 500;

  @GetMapping("/v1/admin/payments")
  public List<PaymentRecord> list(@RequestParam(required = false) String jobId, HttpServletRequest request) {
    Actor.from(request).requireAny("payments.record", "refunds.complete", "audit.view");
    return jobId == null ? payments.findAllByOrderByRecordedAtDesc(Limit.of(SHOWN)) : payments.findByJobIdOrderByRecordedAtDesc(jobId);
  }

  /**
   * What each job should have received and what is recorded against it. Every job is checked; those that do not match come
   * first, then the newest, at most 500 in all (X-Total-Count says how many there are).
   */
  @GetMapping("/v1/admin/payments/reconciliation")
  public ResponseEntity<List<Reconciliation>> reconciliation(HttpServletRequest request) {
    Actor.from(request).requireAny("payments.record", "audit.view");
    Map<String, List<PaymentRecord>> byJob = payments.findAll().stream().collect(Collectors.groupingBy(PaymentRecord::getJobId));
    List<Reconciliation> all = jobs.findAllByOrderByRequestedAtDesc().stream().map(j -> {
      List<PaymentRecord> mine = byJob.getOrDefault(j.getId(), List.of());
      PaymentRules.Balance b = PaymentRules.balance(mine.stream().map(PaymentRecord::moved).toList());
      return new Reconciliation(j.getId(), j.getPriceInr(), j.getPayment().name(), b.receivedInr(), b.refundedInr(), mine.size(),
          PaymentRules.matchesRecords(PaymentRules.Paying.of(j), b), j.getPaymentReview() == null ? null : j.getPaymentReview().reason());
    }).toList();
    Map<Boolean, List<Reconciliation>> fine = all.stream().collect(Collectors.partitioningBy(r -> r.matches() && r.review() == null));
    return ResponseEntity.ok().header("X-Total-Count", String.valueOf(all.size()))
        .body(Stream.concat(fine.get(false).stream(), fine.get(true).stream()).limit(SHOWN).toList());
  }

  /** The record and the job's payment status are saved together, under an id made from the reference: money is never counted twice. */
  @PostMapping("/v1/admin/payments")
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public Recorded record(@Valid @RequestBody RecordRequest body, HttpServletRequest request) {
    Actor actor = Actor.from(request);
    boolean payment = body.kind().equals("PAYMENT");
    actor.require(payment ? "payments.record" : "refunds.complete");
    InspectionJob job = jobs.findById(body.jobId()).orElseThrow(() -> ApiProblem.notFound("Job " + body.jobId()));
    String note = body.note() == null ? "" : body.note();
    String id = PaymentRecord.idFor(body.jobId(), body.kind(), body.method(), body.reference());
    PaymentRecord known = payments.findById(id).orElse(null);
    if (known != null && known.getAmountInr() != body.amountInr()) {
      throw ApiProblem.conflict("Reference " + known.getReference() + " is already recorded for this job with a different amount.");
    }
    PaymentRules.Balance others = PaymentRules.balance(payments.findByJobIdOrderByRecordedAtDesc(body.jobId()).stream()
        .filter(r -> !r.getId().equals(id)).map(PaymentRecord::moved).toList());
    PaymentRules.Paying paying = PaymentRules.Paying.of(job);
    // Money that never fitted the booking goes back without changing whether the booking itself is paid.
    boolean returning = !payment && job.getPayment() != PaymentStatus.REFUND_PENDING && paying.review() != null;
    if (!returning && job.getPayment() != (payment ? PaymentStatus.PENDING : PaymentStatus.REFUND_PENDING)) {
      throw ApiProblem.conflict(known != null ? "This is already recorded." : payment ? "Payment is not pending." : "No refund is pending.");
    }
    if (payment && job.getStatus() == JobStatus.CANCELLED) throw ApiProblem.conflict("This booking is cancelled. Do not take payment for it.");
    if (PaymentRules.amountDue(payment, paying, others) == 0) {
      throw ApiProblem.conflict("The full amount is already recorded under another reference. Enter that reference again to finish it.");
    }
    String problem = PaymentRules.amountProblem(payment, body.amountInr(), note, paying, others);
    if (problem != null) throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "wrong-amount", "The amount is not right", problem);

    String who = actor.name().isEmpty() ? actor.id() : actor.name();
    String paymentBefore = job.getPayment().name();
    PaymentRecord record = known != null ? known : payments.save(new PaymentRecord(id, body.jobId(), body.kind(), body.amountInr(), body.method(),
        body.reference().trim(), note, OffsetDateTime.now(), who));
    InspectionJob updated;
    if (returning) {
      job.setPaymentReview(null);
      job.note(record.getRecordedAt(), actor.id(), "Extra payment returned: " + body.reference().trim());
      updated = jobs.save(job);
    } else {
      updated = jobService.apply(body.jobId(), payment ? new JobAction.MarkPaid() : new JobAction.MarkRefunded(), actor.id());
      if (paying.review() != null) updated.setPaymentReview(null);
    }
    if (known == null) events.recorded(record);
    if (payment && links != null) links.close(updated);
    AuditDetail.describe(payment ? "Payment recorded" : "Refund recorded", "job", body.jobId(), AuditDetail.fields("payment", paymentBefore),
        AuditDetail.fields("payment", updated == null ? null : updated.getPayment().name(), "amountInr", body.amountInr(), "method", body.method(), "reference", body.reference().trim()));
    return new Recorded(record, updated);
  }

  private PaymentLinks links;

  /** Closes the online link once the money came another way; set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setLinks(PaymentLinks links) {
    this.links = links;
  }
}
