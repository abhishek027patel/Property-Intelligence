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
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/** Online payment: the customer's payment link, and the provider's signed webhook (same rules as the monolith). */
@RestController
public class OnlinePaymentController {
  private static final Logger log = LoggerFactory.getLogger(OnlinePaymentController.class);
  private final PaymentGateway gateway;
  private final InspectionJobRepository jobs;
  private final JobService jobService;
  private final PaymentRecordRepository payments;
  private final PaymentEvents events;
  private final String customerAppUrl;
  private com.pi.inspection.domain.PricingSettings pricing;

  /** The online payment switch (Admin · Site); set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  public void setPricing(com.pi.inspection.domain.PricingSettings pricing) {
    this.pricing = pricing;
  }

  public OnlinePaymentController(PaymentGateway gateway, InspectionJobRepository jobs, JobService jobService, PaymentRecordRepository payments,
      PaymentEvents events, @Value("${CUSTOMER_APP_URL:http://localhost:3000}") String customerAppUrl) {
    this.gateway = gateway;
    this.jobs = jobs;
    this.jobService = jobService;
    this.payments = payments;
    this.events = events;
    this.customerAppUrl = customerAppUrl.replaceAll("/$", "");
  }

  /** A link for the customer who booked the job, reused while it has more than 10 minutes left. */
  @PostMapping("/v1/me/jobs/{jobId}/payment-link")
  @Transactional
  public ResponseEntity<Map<String, String>> paymentLink(@PathVariable String jobId, HttpServletRequest request) {
    Actor actor = Actor.from(request).requireRole("customer");
    InspectionJob job = jobs.findById(jobId).filter(j -> actor.id().equals(j.getCustomerId())).orElseThrow(() -> ApiProblem.notFound("Job " + jobId));
    if (job.getPayment() != PaymentStatus.PENDING || job.getStatus() == JobStatus.CANCELLED) {
      throw new ApiProblem(HttpStatus.CONFLICT, "conflict", "Not allowed in the current state", "This job has nothing to pay.");
    }
    if (pricing != null && !pricing.current().features().onlinePayments()) {
      throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "feature-off", "Online payment is switched off",
          "Online payment is not available right now. Our team will share other ways to pay.");
    }
    Map<String, Object> link = job.getPaymentLink();
    if (link != null) {
      OffsetDateTime expires = (OffsetDateTime) link.get("expiresAt");
      if (expires == null || Duration.between(OffsetDateTime.now(), expires).toMinutes() > 10) return ResponseEntity.ok(Map.of("url", (String) link.get("url")));
    }
    PaymentGateway.PaymentLink created = gateway.createPaymentLink(new PaymentGateway.LinkRequest(jobId, job.getPriceInr(),
        job.getProduct() + " — " + job.getPropertyTitle() + ", " + job.getCity() + " (" + jobId + ")",
        job.getCustomerName() == null || job.getCustomerName().isBlank() ? actor.name() : job.getCustomerName(),
        job.getCustomerEmail() != null ? job.getCustomerEmail() : actor.email(), customerAppUrl + "/account?payment=" + java.net.URLEncoder.encode(jobId, java.nio.charset.StandardCharsets.UTF_8)));
    job.setPaymentLink(created.id(), created.url(), created.expiresAt());
    jobs.save(job);
    if (link != null && links != null) links.close(jobId, (String) link.get("id")); // the one it replaces
    AuditDetail.describe("Payment link created", "job", jobId, null, AuditDetail.fields("provider", gateway.provider(), "linkId", created.id()));
    return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("url", created.url()));
  }

  /**
   * The provider's webhook. No sign-in: the signature on the raw body is the authentication. It gets
   * 200 once the money is recorded and the job agrees with it; money that does not fit is kept and shown to operations.
   */
  @PostMapping(value = "/v1/payments/webhooks/razorpay", consumes = MediaType.ALL_VALUE)
  @Transactional
  public ResponseEntity<Map<String, Object>> webhook(@RequestBody(required = false) byte[] raw,
      @RequestHeader(value = "x-razorpay-signature", required = false) String signature) {
    if (!"razorpay".equals(gateway.provider())) {
      throw new ApiProblem(HttpStatus.NOT_FOUND, "not-found", "Not found", "No route for POST /v1/payments/webhooks/razorpay");
    }
    byte[] body = raw == null ? new byte[0] : raw;
    if (!gateway.verifyWebhook(body, signature)) {
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED).contentType(MediaType.APPLICATION_PROBLEM_JSON)
          .body(Map.of("type", "about:blank", "title", "Invalid signature", "status", 401));
    }
    PaymentGateway.WebhookEvent event = gateway.parseWebhook(body);
    if (event == null) return ResponseEntity.ok(Map.of("status", "ignored"));
    InspectionJob job = jobs.findById(event.jobId()).orElse(null);
    if (job == null) {
      log.warn("payment webhook for unknown job {} link {}", event.jobId(), event.linkId());
      return ResponseEntity.ok(Map.of("status", "ignored"));
    }
    // The signature and our own reference say whose money this is; which of the job's links was paid does not matter.
    String id = PaymentRecord.idFor(gateway.provider(), event.paymentId());
    PaymentRecord known = payments.findById(id).orElse(null);
    PaymentRecord record = known;
    if (record == null) {
      record = payments.save(new PaymentRecord(id, event.jobId(), "PAYMENT", event.amountInr(), "GATEWAY", event.paymentId(),
          gateway.provider() + (event.method() == null ? "" : " · " + event.method()), OffsetDateTime.now(), "Payment gateway"));
      events.recorded(record);
    }
    int price = job.getPriceInr();
    int net = PaymentRules.balance(payments.findByJobIdOrderByRecordedAtDesc(event.jobId()).stream().map(PaymentRecord::moved).toList()).netInr();
    String system = gateway.provider() + "-webhook";
    String before = job.getPayment().name();
    if (job.getPayment() == PaymentStatus.PENDING && net >= price) {
      boolean cancelled = job.getStatus() == JobStatus.CANCELLED;
      InspectionJob updated = jobService.apply(event.jobId(), new JobAction.MarkPaid(), system);
      updated.setPaymentReview(net > price && !cancelled ? new PaymentRules.Review(record.getRecordedAt(), "More was paid than the price.", net - price) : null);
      audit(system, "Payment received online", updated, before, event);
      return ResponseEntity.ok(Map.of("status", "recorded"));
    }
    // Money that does not settle the booking: too little, or paid again. Shown to staff until it is returned.
    int flagged = job.getPaymentReview() == null ? 0 : job.getPaymentReview().amountInr();
    PaymentRules.Review wrong = switch (job.getPayment()) {
      case PENDING -> new PaymentRules.Review(record.getRecordedAt(), "Less was paid than the price.", net);
      case PAID -> new PaymentRules.Review(record.getRecordedAt(), "The customer paid twice.", net - price);
      case REFUNDED -> known == null ? new PaymentRules.Review(record.getRecordedAt(), "Paid again after the refund.", event.amountInr() + flagged) : null;
      case REFUND_PENDING -> null; // a refund is already due and covers everything received
    };
    if (wrong == null || wrong.amountInr() <= 0 || flagged == wrong.amountInr()) return ResponseEntity.ok(Map.of("status", "already-recorded"));
    log.warn("payment needs review: job {} {}", event.jobId(), wrong.reason());
    job.setPaymentReview(wrong);
    job.note(record.getRecordedAt(), system, "Payment to check: " + wrong.reason());
    audit(system, "Payment received that needs a check", jobs.save(job), before, event);
    return ResponseEntity.ok(Map.of("status", "needs-review"));
  }

  private static void audit(String system, String action, InspectionJob job, String before, PaymentGateway.WebhookEvent event) {
    AuditDetail.describeAs(system, "Payment gateway", action, "job", event.jobId(), AuditDetail.fields("payment", before),
        AuditDetail.fields("payment", job.getPayment().name(), "amountInr", event.amountInr(), "reference", event.paymentId()));
  }

  private PaymentLinks links;

  /** Closes the link a new one replaces; set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setLinks(PaymentLinks links) {
    this.links = links;
  }
}
