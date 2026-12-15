package com.pi.inspection.api;

import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.payments.PaymentRecordRepository;
import com.pi.inspection.security.InternalToken;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * This service's part of the management analytics (document-service, SSOT 107): each job's fields the rules use
 * (no customer names or contact details) and the payment records.
 */
@RestController
public class AnalyticsPartController {
  /** The one UTC form the analytics rules compare as text (JavaScript's toISOString). */
  public static final DateTimeFormatter ISO_UTC = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

  private final InspectionJobRepository jobs;
  private final PaymentRecordRepository payments;
  private final InternalToken token;

  public AnalyticsPartController(InspectionJobRepository jobs, PaymentRecordRepository payments, InternalToken token) {
    this.jobs = jobs;
    this.payments = payments;
    this.token = token;
  }

  @GetMapping("/internal/analytics")
  public Map<String, Object> part(@RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    List<Map<String, Object>> jobRows = jobs.findAllByOrderByRequestedAtDesc().stream().map(AnalyticsPartController::row).toList();
    List<Map<String, Object>> paymentRows = payments.findAllByOrderByRecordedAtDesc().stream().map(p -> Map.<String, Object>of(
        "jobId", p.getJobId(), "kind", p.getKind(), "amountInr", p.getAmountInr(), "recordedAt", ISO_UTC.format(p.getRecordedAt()))).toList();
    return Map.of("jobs", jobRows, "payments", paymentRows);
  }

  static Map<String, Object> row(InspectionJob j) {
    Map<String, Object> r = new LinkedHashMap<>();
    r.put("requestedAt", ISO_UTC.format(j.getRequestedAt()));
    r.put("status", j.getStatus().name());
    r.put("payment", j.getPayment().name());
    r.put("city", j.getCity());
    r.put("qa", j.getQa().stream().map(q -> Map.of("decision", q.decision().name())).toList());
    r.put("audit", j.getAudit().stream().map(e -> Map.of("action", e.action(), "at", ISO_UTC.format(e.at()))).toList());
    return r;
  }
}
