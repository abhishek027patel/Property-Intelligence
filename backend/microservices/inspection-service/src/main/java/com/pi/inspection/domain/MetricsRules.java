package com.pi.inspection.domain;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pi.inspection.domain.JobState.AuditEntry;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.function.Predicate;

/**
 * Dashboard numbers (packages/domain/src/metrics.ts; SSOT 107, 140.4), as the API returns them. Checked against
 * packages/domain/test/vectors/records.json.
 */
public final class MetricsRules {
  private MetricsRules() {}

  public static final EnumSet<JobStatus> OPEN = EnumSet.of(JobStatus.REQUESTED, JobStatus.SCHEDULED, JobStatus.IN_PROGRESS, JobStatus.SUBMITTED,
      JobStatus.QA_REVIEW, JobStatus.APPROVED);

  /** The fields the dashboard reads. */
  public record Job(String id, JobStatus status, PaymentStatus payment, int priceInr, OffsetDateTime requestedAt, String inspectorId,
      List<AuditEntry> audit) {
    public static Job of(InspectionJob j) {
      return new Job(j.getId(), j.getStatus(), j.getPayment(), j.getPriceInr(), j.getRequestedAt(), j.getInspectorId(), j.getAudit());
    }
  }

  public static ObjectNode dashboardMetrics(List<Job> jobs, List<String> inspectorIds) {
    JsonNodeFactory json = JsonNodeFactory.instance;
    ObjectNode out = json.objectNode();
    ObjectNode byStatus = out.putObject("byStatus");
    for (JobStatus s : JobStatus.values()) byStatus.put(s.name(), (int) jobs.stream().filter(j -> j.status() == s).count());
    List<Job> open = jobs.stream().filter(j -> OPEN.contains(j.status())).toList();
    out.put("openJobs", open.size());
    ids(out.putArray("readyToSchedule"), jobs, j -> j.status() == JobStatus.REQUESTED && j.payment() == PaymentStatus.PAID);
    ids(out.putArray("qaQueue"), jobs, j -> j.status() == JobStatus.SUBMITTED || j.status() == JobStatus.QA_REVIEW);
    ids(out.putArray("toDeliver"), jobs, j -> j.status() == JobStatus.APPROVED);
    ids(out.putArray("paymentsPending"), jobs, j -> j.payment() == PaymentStatus.PENDING && j.status() != JobStatus.CANCELLED);
    ids(out.putArray("refundsPending"), jobs, j -> j.payment() == PaymentStatus.REFUND_PENDING);
    out.put("paidWorkInProgressInr", open.stream().filter(j -> j.payment() == PaymentStatus.PAID).mapToInt(Job::priceInr).sum());

    // Request → delivery, in hours, from the first audit entry that mentions delivery.
    List<Double> hours = new ArrayList<>();
    for (Job j : jobs) {
      if (j.status() != JobStatus.DELIVERED || j.requestedAt() == null) continue;
      j.audit().stream().filter(e -> e.action().toLowerCase().contains("deliver")).findFirst()
          .ifPresent(e -> hours.add(Duration.between(j.requestedAt(), e.at()).toMillis() / 3_600_000.0));
    }
    ObjectNode turnaround = out.putObject("turnaroundHours");
    if (hours.isEmpty()) turnaround.putNull("average");
    else turnaround.put("average", (int) Math.round(hours.stream().mapToDouble(Double::doubleValue).sum() / hours.size()));
    turnaround.put("jobs", hours.size());

    ArrayNode load = out.putArray("inspectorLoad");
    for (String id : inspectorIds) {
      load.addObject().put("inspectorId", id).put("active", (int) open.stream()
          .filter(j -> id.equals(j.inspectorId()) && (j.status() == JobStatus.SCHEDULED || j.status() == JobStatus.IN_PROGRESS)).count());
    }
    return out;
  }

  private static void ids(ArrayNode into, List<Job> jobs, Predicate<Job> pred) {
    jobs.stream().filter(pred).forEach(j -> into.add(j.id()));
  }
}
