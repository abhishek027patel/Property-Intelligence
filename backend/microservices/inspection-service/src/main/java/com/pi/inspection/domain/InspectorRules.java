package com.pi.inspection.domain;

import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.QaDecision;
import com.pi.inspection.domain.JobState.QaFindingReview;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Scheduling rules and workload (packages/domain/src/inspectors.ts). Checked against the shared cases in
 * packages/domain/test/vectors/inspectors.json, so the two implementations cannot drift.
 */
public final class InspectorRules {
  private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");

  private InspectorRules() {}

  /** Calendar date in India (all scheduling is in IST). */
  public static String istDate(OffsetDateTime at) {
    return at.atZoneSameInstant(INDIA).toLocalDate().toString();
  }

  /** Reasons this inspector cannot take this job at this time. Empty = can be scheduled. */
  public static List<String> schedulingProblems(InspectorProfile inspector, String jobId, String city, OffsetDateTime scheduledAt,
      List<JobState> allJobs) {
    List<String> problems = new ArrayList<>();
    String name = inspector.getName();
    if (!inspector.isActive()) problems.add(name + " is not active.");
    if (inspector.getCities().stream().noneMatch(c -> c.equalsIgnoreCase(city))) problems.add(name + " does not cover " + city + ".");
    String day = istDate(scheduledAt);
    Optional<InspectorProfile.Unavailability> away = inspector.getUnavailable().stream()
        .filter(u -> u.from().toString().compareTo(day) <= 0 && day.compareTo(u.to().toString()) <= 0).findFirst();
    away.ifPresent(u -> problems.add(name + " is unavailable on " + day + (u.reason() == null || u.reason().isEmpty() ? "" : " (" + u.reason() + ")") + "."));
    long sameDay = allJobs.stream()
        .filter(j -> !j.id().equals(jobId) && inspector.getId().equals(j.inspectorId()) && j.scheduledAt() != null
            && istDate(j.scheduledAt()).equals(day) && (j.status() == JobStatus.SCHEDULED || j.status() == JobStatus.IN_PROGRESS))
        .count();
    if (sameDay >= inspector.getDailyCapacity()) {
      problems.add(name + " already has " + sameDay + " inspection(s) on " + day + " (capacity " + inspector.getDailyCapacity() + ").");
    }
    return problems;
  }

  /** Workload and QA-derived quality signals, as counts (never a single rating). */
  public record Workload(String inspectorId, int upcoming, int inProgress, int inQa, int completed, int findingsReviewed, int findingsTotal,
      int changesRequested, Double evidencePerFinding) {}

  public static Workload workload(String inspectorId, List<JobState> jobs) {
    List<JobState> mine = jobs.stream().filter(j -> inspectorId.equals(j.inspectorId())).toList();
    List<QaFindingReview> reviews = mine.stream().flatMap(j -> j.qa().stream()).toList();
    int evidence = reviews.stream().mapToInt(QaFindingReview::evidenceCount).sum();
    return new Workload(inspectorId,
        count(mine, JobStatus.SCHEDULED),
        count(mine, JobStatus.IN_PROGRESS),
        count(mine, JobStatus.SUBMITTED, JobStatus.QA_REVIEW),
        count(mine, JobStatus.APPROVED, JobStatus.DELIVERED),
        (int) reviews.stream().filter(q -> q.decision() != QaDecision.PENDING).count(),
        reviews.size(),
        (int) reviews.stream().filter(q -> q.decision() == QaDecision.CHANGES_REQUESTED).count(),
        reviews.isEmpty() ? null : Math.round(evidence * 10.0 / reviews.size()) / 10.0);
  }

  private static int count(List<JobState> jobs, JobStatus... statuses) {
    List<JobStatus> wanted = List.of(statuses);
    return (int) jobs.stream().filter(j -> wanted.contains(j.status())).count();
  }
}
