package com.pi.inspection.api;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.ReportRecord;
import com.pi.inspection.domain.ReportRecordRepository;
import com.pi.inspection.payments.PaymentRecordRepository;
import com.pi.inspection.readmodel.ConsentViewRepository;
import com.pi.inspection.readmodel.PropertyView;
import com.pi.inspection.readmodel.PropertyViewRepository;
import com.pi.inspection.security.InternalToken;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * This service's part of a customer's data export and account deletion (SSOT 57, 59), called by document-service
 * (privacy). Bookings are anonymised (anonymiseJob); payment records are kept for accounting, as the deletion plan says.
 */
@RestController
public class PrivacyController {
  private final InspectionJobRepository jobs;
  private final PaymentRecordRepository payments;
  private final PropertyViewRepository properties;
  private final ConsentViewRepository consents;
  private final ReportRecordRepository reports;
  private final InternalToken token;

  public PrivacyController(InspectionJobRepository jobs, PaymentRecordRepository payments, PropertyViewRepository properties,
      ConsentViewRepository consents, ReportRecordRepository reports, InternalToken token) {
    this.reports = reports;
    this.jobs = jobs;
    this.payments = payments;
    this.properties = properties;
    this.consents = consents;
    this.token = token;
  }

  public record EraseRequest(@NotBlank @Pattern(regexp = "^DEL-[A-Z0-9]{8}$") String requestId) {}

  /** Bookings and payments as the monolith's data export shows them, and what the deletion plan needs about each job. */
  @GetMapping("/internal/privacy/customers/{customerId}")
  public Map<String, Object> export(@PathVariable String customerId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    List<InspectionJob> mine = jobs.findByCustomerIdOrderByRequestedAtAsc(customerId);
    Set<String> ids = mine.stream().map(InspectionJob::getId).collect(Collectors.toSet());
    List<Map<String, Object>> bookings = mine.stream().map(j -> {
      Map<String, Object> b = new LinkedHashMap<>();
      b.put("id", j.getId());
      b.put("propertyId", j.getPropertyId());
      b.put("product", j.getProduct());
      b.put("priceInr", j.getPriceInr());
      b.put("status", j.getStatus().name());
      b.put("payment", j.getPayment().name());
      b.put("requestedAt", j.getRequestedAt());
      b.put("scheduledAt", j.getScheduledAt());
      b.put("name", j.getCustomerName());
      b.put("email", j.getCustomerEmail());
      b.put("phone", j.getCustomerPhone());
      b.put("whatsappOptIn", j.isWhatsappOptIn());
      b.put("accessContact", j.getAccessContact());
      b.put("notes", j.getCustomerNotes());
      return b;
    }).toList();
    List<Map<String, Object>> paid = payments.findByJobIdInOrderByRecordedAtAsc(ids).stream().map(p -> {
      Map<String, Object> r = new LinkedHashMap<>();
      r.put("jobId", p.getJobId());
      r.put("kind", p.getKind());
      r.put("amountInr", p.getAmountInr());
      r.put("method", p.getMethod());
      r.put("recordedAt", p.getRecordedAt());
      return r;
    }).toList();
    List<Map<String, Object>> plan = mine.stream()
        .map(j -> Map.<String, Object>of("id", j.getId(), "customerId", customerId, "status", j.getStatus().name(), "payment", j.getPayment().name()))
        .toList();
    List<Map<String, Object>> corrections = reports.findAllById(ids).stream().flatMap(r -> r.getCorrections().stream()).filter(c -> c.reportedBy(customerId))
        .map(c -> AuditDetail.fields("jobId", c.jobId(), "id", c.id(), "at", c.at(), "aboutLabel", c.aboutLabel(), "wrong", c.wrong(), "suggestion", c.suggestion(),
            "status", c.status(), "note", c.note(), "publishedAt", c.publishedAt())).toList();
    return Map.of("bookings", bookings, "payments", paid, "jobs", plan, "reportCorrections", corrections);
  }

  public record Contact(String phone, String email) {}

  /**
   * For document-service, when a customer accepts a vendor's quote: the phone and e-mail they gave with the latest booking for
   * this property. Nulls when they gave none.
   */
  @GetMapping("/internal/customers/{customerId}/properties/{propertyId}/contact")
  public Contact contact(@PathVariable String customerId, @PathVariable String propertyId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    List<InspectionJob> latest = jobs.findByCustomerIdOrderByRequestedAtAsc(customerId).reversed().stream().filter(j -> j.getPropertyId().equals(propertyId)).toList();
    return new Contact(latest.stream().map(InspectionJob::getCustomerPhone).filter(p -> p != null && !p.isBlank()).findFirst().orElse(null),
        latest.stream().map(InspectionJob::getCustomerEmail).filter(e -> e != null && !e.isBlank()).findFirst().orElse(null));
  }

  /** For account-service: everybody who booked, with the name and e-mail of the latest booking that has one. */
  @GetMapping("/internal/customers")
  public Map<String, Object> customers(@RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    Map<String, Map<String, Object>> known = new LinkedHashMap<>();
    jobs.customers().forEach(c -> {
      Map<String, Object> before = known.get(c.id());
      Map<String, Object> person = new LinkedHashMap<>();
      person.put("id", c.id());
      person.put("name", c.name() != null ? c.name() : "Customer");
      person.put("email", c.email() != null && !c.email().isBlank() ? c.email() : before == null ? null : before.get("email"));
      known.put(c.id(), person);
    });
    return Map.of("customers", List.copyOf(known.values()));
  }

  /** Idempotent: a second call finds nothing linked to the customer any more. */
  @PostMapping("/internal/privacy/customers/{customerId}/erase")
  @Transactional
  public Map<String, Object> erase(@PathVariable String customerId, @Valid @RequestBody EraseRequest body,
      @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    String pseudonym = "deleted:" + body.requestId();
    List<InspectionJob> mine = jobs.findByCustomerIdOrderByRequestedAtAsc(customerId);
    // Before the jobs, which say whose reports they are. What was decided stays with the report; the customer's words do not.
    List<ReportRecord> reported = reports.findAllById(mine.stream().map(InspectionJob::getId).toList()).stream()
        .filter(r -> r.getCorrections().stream().anyMatch(c -> c.reportedBy(customerId))).toList();
    reported.forEach(r -> r.setCorrections(r.getCorrections().stream().map(c -> c.reportedBy(customerId) ? c.erased(pseudonym) : c).toList()));
    reports.saveAll(reported);
    mine.forEach(j -> j.anonymise(pseudonym));
    jobs.saveAll(mine);
    // The local copies follow: who owns which property, and the customer's consent.
    List<PropertyView> owned = properties.findByCreatedBy(customerId);
    owned.forEach(p -> p.unlinkCustomer(pseudonym));
    properties.saveAll(owned);
    consents.findById(customerId).ifPresent(consents::delete);
    return Map.of("jobsAnonymised", mine.size());
  }
}
