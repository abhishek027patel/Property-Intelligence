package com.pi.inspection.payments;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.JobService;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.PaymentStatus;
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
import java.util.UUID;
import org.springframework.http.HttpStatus;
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
      @NotNull @Size(min = 3, max = 120) String reference, @Size(max = 1000) String note) {}

  public record Recorded(PaymentRecord record, InspectionJob job) {}

  public record Reconciliation(String jobId, int priceInr, String payment, int receivedInr, int refundedInr, int records, boolean matches) {}

  @GetMapping("/v1/admin/payments")
  public List<PaymentRecord> list(@RequestParam(required = false) String jobId, HttpServletRequest request) {
    Actor actor = Actor.from(request);
    if (!actor.can("payments.record") && !actor.can("refunds.complete") && !actor.can("audit.view")) throw forbidden("payments.record");
    return jobId == null ? payments.findAllByOrderByRecordedAtDesc() : payments.findByJobIdOrderByRecordedAtDesc(jobId);
  }

  /** What each job should have received and what is recorded against it. */
  @GetMapping("/v1/admin/payments/reconciliation")
  public List<Reconciliation> reconciliation(HttpServletRequest request) {
    Actor actor = Actor.from(request);
    if (!actor.can("payments.record") && !actor.can("audit.view")) throw forbidden("payments.record");
    List<PaymentRecord> all = payments.findAll();
    return jobs.findAllByOrderByRequestedAtDesc().stream().map(j -> {
      List<PaymentRecord> mine = all.stream().filter(p -> p.getJobId().equals(j.getId())).toList();
      int received = mine.stream().filter(p -> p.getKind().equals("PAYMENT")).mapToInt(PaymentRecord::getAmountInr).sum();
      int refunded = mine.stream().filter(p -> p.getKind().equals("REFUND")).mapToInt(PaymentRecord::getAmountInr).sum();
      return new Reconciliation(j.getId(), j.getPriceInr(), j.getPayment().name(), received, refunded, mine.size(),
          j.getPayment() != PaymentStatus.PAID || received >= j.getPriceInr());
    }).toList();
  }

  @PostMapping("/v1/admin/payments")
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public Recorded record(@Valid @RequestBody RecordRequest body, HttpServletRequest request) {
    Actor actor = Actor.from(request);
    boolean payment = body.kind().equals("PAYMENT");
    String needed = payment ? "payments.record" : "refunds.complete";
    if (!actor.can(needed)) throw forbidden(needed);
    InspectionJob job = jobs.findById(body.jobId()).orElseThrow(() -> ApiProblem.notFound("Job " + body.jobId()));
    if (body.amountInr() > job.getPriceInr()) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "amount-too-high", "Amount is more than the job price", "The job price is ₹" + job.getPriceInr() + ".");
    }
    String who = actor.name().isEmpty() ? actor.id() : actor.name();
    String paymentBefore = job.getPayment().name();
    InspectionJob updated = jobService.apply(body.jobId(), payment ? new JobAction.MarkPaid() : new JobAction.MarkRefunded(), who);
    PaymentRecord record = payments.save(new PaymentRecord(UUID.randomUUID().toString(), body.jobId(), body.kind(), body.amountInr(), body.method(),
        body.reference().trim(), body.note() == null ? "" : body.note(), OffsetDateTime.now(), who));
    events.recorded(record);
    AuditDetail.describe(payment ? "Payment recorded" : "Refund recorded", "job", body.jobId(), AuditDetail.fields("payment", paymentBefore),
        AuditDetail.fields("payment", updated == null ? null : updated.getPayment().name(), "amountInr", body.amountInr(), "method", body.method(), "reference", body.reference()));
    return new Recorded(record, updated);
  }

  private static ApiProblem forbidden(String permission) {
    return new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Not allowed for this role", "Needs " + permission + ".");
  }
}
