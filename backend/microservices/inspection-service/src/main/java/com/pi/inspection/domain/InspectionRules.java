package com.pi.inspection.domain;

import com.pi.inspection.domain.JobState.QaDecision;
import com.pi.inspection.domain.JobState.QaFindingReview;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Inspection completeness (packages/domain/src/inspection-rules.ts) and the hand-off to QA (inspection-handoff.ts).
 * Checked against packages/domain/test/vectors/inspection.json.
 */
public final class InspectionRules {
  private InspectionRules() {}

  public static final String NO_FINDINGS_ID = "COVERAGE";

  public static final Map<String, String> PROBLEM_TEXT = Map.of(
      "NO_COVERAGE", "Choose assessed, limited, not accessible or not assessed",
      "COVERAGE_REASON_MISSING", "Say why this was not fully assessed",
      "OBSERVATION_MISSING", "Describe what you observed",
      "EVIDENCE_MISSING", "Add a photo, or say why there is none");

  public record ItemIssue(String itemId, List<String> problems) {}

  public record RoomIssue(String roomId, List<String> problems) {}

  public record SubmissionCheck(boolean ready, int completeCount, int totalCount, int findingCount, boolean notCheckedIn,
      List<ItemIssue> incomplete, List<RoomIssue> roomIssues) {}

  public static List<String> itemProblems(InspectionDraft.ItemResult r) {
    if (r == null || r.coverage() == null) return List.of("NO_COVERAGE");
    List<String> problems = new ArrayList<>();
    if (!"ASSESSED".equals(r.coverage()) && r.coverageReason().trim().isEmpty()) problems.add("COVERAGE_REASON_MISSING");
    boolean finding = r.severity() != null;
    if (finding && r.observation().trim().isEmpty()) problems.add("OBSERVATION_MISSING");
    if (finding && r.photoEvidenceIds().isEmpty() && r.noEvidenceReason().trim().isEmpty()) problems.add("EVIDENCE_MISSING");
    return problems;
  }

  public static List<String> roomProblems(InspectionDraft.Room room) {
    List<String> problems = new ArrayList<>();
    if (room.room().trim().isEmpty()) problems.add("Room name is missing");
    String[][] values = {{"Length", room.lengthM()}, {"Width", room.widthM()}, {"Height", room.heightM()}};
    for (String[] v : values) {
      if (v[1].trim().isEmpty()) continue; // optional
      double n = jsNumber(v[1]);
      if (!Double.isFinite(n) || n <= 0 || n > 100) problems.add(v[0] + " must be a number of metres between 0 and 100");
    }
    return problems;
  }

  public static SubmissionCheck checkSubmission(InspectionDraft draft, List<Checklist.Item> checklist) {
    List<ItemIssue> incomplete = new ArrayList<>();
    int findings = 0;
    for (Checklist.Item item : checklist) {
      InspectionDraft.ItemResult r = draft.results().get(item.id());
      List<String> problems = itemProblems(r);
      if (!problems.isEmpty()) incomplete.add(new ItemIssue(item.id(), problems));
      if (r != null && r.severity() != null) findings++;
    }
    List<RoomIssue> roomIssues = new ArrayList<>();
    for (InspectionDraft.Room room : draft.rooms()) {
      List<String> problems = roomProblems(room);
      if (!problems.isEmpty()) roomIssues.add(new RoomIssue(room.id(), problems));
    }
    boolean notCheckedIn = draft.checkedInAt() == null;
    return new SubmissionCheck(incomplete.isEmpty() && roomIssues.isEmpty() && !notCheckedIn, checklist.size() - incomplete.size(),
        checklist.size(), findings, notCheckedIn, incomplete, roomIssues);
  }

  /** QA items: one per recorded issue; if none, one item asking QA to confirm coverage (an empty QA list cannot be approved). */
  public static List<QaFindingReview> qaItems(InspectionDraft draft, List<Checklist.Item> checklist) {
    List<QaFindingReview> items = new ArrayList<>();
    for (Checklist.Item item : checklist) {
      InspectionDraft.ItemResult r = draft.results().get(item.id());
      if (r == null || r.severity() == null) continue;
      String obs = r.observation();
      String title = item.label() + (obs.isEmpty() ? "" : " — " + obs.substring(0, Math.min(80, obs.length())));
      items.add(new QaFindingReview("F-" + item.id(), title, r.severity(), r.photoEvidenceIds().size(), QaDecision.PENDING, ""));
    }
    if (!items.isEmpty()) return items;
    int photos = draft.results().values().stream().mapToInt(r -> r.photoEvidenceIds().size()).sum();
    return List.of(new QaFindingReview(NO_FINDINGS_ID, "No issues recorded — confirm coverage and evidence", "NONE", photos, QaDecision.PENDING, ""));
  }

  /** JavaScript Number(text) for the inputs a room field can hold: decimals, exponents and 0x/0o/0b; anything else is NaN. */
  static double jsNumber(String text) {
    String s = text.trim();
    try {
      if (s.matches("0[xX][0-9a-fA-F]+")) return Long.parseLong(s.substring(2), 16);
      if (s.matches("0[oO][0-7]+")) return Long.parseLong(s.substring(2), 8);
      if (s.matches("0[bB][01]+")) return Long.parseLong(s.substring(2), 2);
      if (s.matches("[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?")) return Double.parseDouble(s);
      if (s.matches("[+-]?Infinity")) return s.startsWith("-") ? Double.NEGATIVE_INFINITY : Double.POSITIVE_INFINITY;
    } catch (NumberFormatException e) {
      return Double.NaN;
    }
    return Double.NaN;
  }
}
