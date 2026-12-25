package com.pi.inspection.domain;

import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.ReportDraft.DraftFinding;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A mistake somebody reported in an approved report (packages/domain/src/report-corrections.ts; the shared cases are in
 * test/vectors/report-corrections.json). QA accepts or rejects it, corrects a copy and publishes that with a note.
 */
public record ReportCorrection(String id, String jobId, String propertyTitle, String at, String from, String byId, String byName, String about,
    String aboutLabel, String wrong, String suggestion, String status, String decidedAt, String decidedBy, String note, String publishedAt) {
  /** Before approval the report is simply edited. */
  public static final Set<JobStatus> CORRECTABLE = EnumSet.of(JobStatus.APPROVED, JobStatus.DELIVERED);
  private static final int MIN = 10, MAX = 1000, MAX_WAITING = 10;

  /** What the customer sees of their own request: never who at the company decided. */
  public record Own(String id, String at, String aboutLabel, String wrong, String suggestion, String status, String note, String publishedAt) {}

  /** The copy QA corrects while the approved report stays as it is. */
  public record Revision(ReportDraft draft, String openedAt, String openedBy) {}

  /** A corrected version that was published; {@code replaced} is the version before. */
  public record Corrected(String at, int version, String text, String by, int replaced) {}

  public Own own() {
    return new Own(id, at, aboutLabel, wrong, suggestion, status, note, publishedAt);
  }

  public boolean waiting() {
    return status.equals("OPEN") || status.equals("ACCEPTED");
  }

  public boolean reportedBy(String customerId) {
    return from.equals("CUSTOMER") && byId.equals(customerId);
  }

  public ReportCorrection decided(String next, String when, String who, String why) {
    return new ReportCorrection(id, jobId, propertyTitle, at, from, byId, byName, about, aboutLabel, wrong, suggestion, next, when, who, why, publishedAt);
  }

  public ReportCorrection published(String when) {
    return new ReportCorrection(id, jobId, propertyTitle, at, from, byId, byName, about, aboutLabel, wrong, suggestion, "PUBLISHED", decidedAt, decidedBy, note, when);
  }

  /** The decision stays with the report; the customer's words and name do not. */
  public ReportCorrection erased(String pseudonym) {
    return new ReportCorrection(id, jobId, propertyTitle, at, from, pseudonym, "Deleted customer", about, aboutLabel, "", "", status, decidedAt, decidedBy, note, publishedAt);
  }

  /** What a request can be about, with the words shown. */
  public static Map<String, String> choices(List<DraftFinding> findings) {
    Map<String, String> out = new LinkedHashMap<>();
    findings.forEach(f -> out.putIfAbsent(f.id(), "Finding: " + f.title()));
    out.putIfAbsent("SUMMARY", "Summary and decision");
    out.putIfAbsent("COVERAGE", "What was assessed");
    out.putIfAbsent("COSTS", "Costs");
    out.putIfAbsent("OTHER", "Something else");
    return out;
  }

  public static List<String> problems(String about, String wrong, String suggestion, List<DraftFinding> findings, long waiting) {
    List<String> out = new ArrayList<>();
    if (!choices(findings).containsKey(about)) out.add("Choose which part of the report it is about.");
    if (wrong.strip().length() < MIN) out.add("Say what is wrong (at least " + MIN + " characters).");
    if (suggestion.strip().length() < MIN) out.add("Say what you suggest (at least " + MIN + " characters).");
    if (Math.max(wrong.length(), suggestion.length()) > MAX) out.add("Keep each answer under " + MAX + " characters.");
    if (waiting >= MAX_WAITING) out.add("Several corrections for this report are waiting already. QA looks at those first.");
    return out;
  }

  /** Null when QA may decide this. An accepted one can still be rejected, until the corrected report is published. */
  public String decisionProblem(String decision, String why) {
    if (!waiting()) return "This request is already closed.";
    if (decision.equals("ACCEPTED") && status.equals("ACCEPTED")) return "This request is already accepted.";
    if (decision.equals("REJECTED") && why.strip().length() < MIN) return "Say why it is rejected (at least " + MIN + " characters). Whoever reported it sees this.";
    return null;
  }

  /** What stands in the way of publishing the corrected copy, besides the usual report checks. */
  public static List<String> publishProblems(ReportDraft approved, ReportDraft corrected, String note) {
    List<String> out = new ArrayList<>();
    if (corrected.version() == approved.version()) out.add("Nothing is changed yet: correct the report and save it first.");
    if (note.strip().length() < MIN) out.add("Tell the customer what changed (at least " + MIN + " characters).");
    return out;
  }
}
