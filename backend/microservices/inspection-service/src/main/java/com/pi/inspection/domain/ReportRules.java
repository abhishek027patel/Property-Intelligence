package com.pi.inspection.domain;

import com.pi.inspection.domain.ReportDraft.DraftFinding;
import com.pi.inspection.domain.ReportDraft.DraftSystem;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Report rules (packages/domain/src/report.ts and reportFindingsFromInspection in inspection-handoff.ts). Checked against
 * packages/domain/test/vectors/report.json.
 */
public final class ReportRules {
  private ReportRules() {}

  public static final List<String> SYSTEMS = List.of("Structure", "Electrical", "Plumbing", "Interior", "Exterior", "Documents");

  public static final String DEFAULT_BASIS =
      "This report reflects evidence available on the inspection date. Observations are visual unless stated. Cost ranges are indicative platform estimates and exclude concealed conditions, taxes and scope changes. Document review is not a title guarantee. Obtain qualified professional and legal advice before commitment.";

  /** Wording that implies certification or a guarantee (SSOT 5, 21, 129.5). Java 21's \b is ASCII, as in JavaScript. */
  private static final Pattern FORBIDDEN = Pattern.compile(
      "\\b(passed|certif(?:y|ies|ied)|guarantee(?:s|d)?|100% safe|structurally safe|title (?:is )?clear|no risk)\\b", Pattern.CASE_INSENSITIVE);

  public static String forbiddenWording(String text) {
    Matcher m = FORBIDDEN.matcher(text);
    return m.find() ? m.group() : null;
  }

  /** Everything that stops the report from being approved. Empty = ready. */
  public static List<String> reportProblems(ReportDraft d) {
    List<String> problems = new ArrayList<>();
    if (blank(d.decisionSignal())) problems.add("Add the decision signal (one line).");
    if (blank(d.summary())) problems.add("Add the executive summary.");
    if (blank(d.nextSteps())) problems.add("Add what the buyer should do next.");
    if (blank(d.basis())) problems.add("Add the report basis and limitations.");
    if (d.inspectedOn() == null || d.inspectedOn().isEmpty()) problems.add("Add the inspection date.");

    for (String name : SYSTEMS) {
      DraftSystem s = d.systems().stream().filter(x -> name.equals(x.system())).findFirst().orElse(null);
      if (s == null || s.coverage() == null) problems.add(name + ": choose the assessment coverage.");
      else if (!"ASSESSED".equals(s.coverage()) && blank(s.note())) problems.add(name + ": say why it was not fully assessed.");
    }

    for (DraftFinding f : d.findings()) {
      String label = f.id() + " " + (f.title() == null || f.title().isEmpty() ? "(untitled)" : f.title());
      if (blank(f.title())) problems.add(label + ": add a title.");
      if (blank(f.summary())) problems.add(label + ": describe what was observed.");
      if (blank(f.location())) problems.add(label + ": add the location.");
      if (blank(f.confidenceBasis())) problems.add(label + ": explain the confidence.");
      if (blank(f.recommendation())) problems.add(label + ": add a recommendation.");
      if (!f.needsQuote()) {
        if (f.estimateMin() == null || f.estimateMax() == null) problems.add(label + ": add an estimate range or mark it as needing a quote.");
        else if (f.estimateMin() < 0 || f.estimateMin() > f.estimateMax()) problems.add(label + ": the estimate range is invalid.");
      }
      if ("AI_DETECTED".equals(f.verification()) && !"REQUIRED".equals(f.professionalReview())) {
        problems.add(label + ": AI-detected — confirm it on site or mark professional review as required.");
      }
    }

    List<String[]> texts = new ArrayList<>(List.of(
        new String[] {"Decision signal", d.decisionSignal()}, new String[] {"Summary", d.summary()}, new String[] {"Next steps", d.nextSteps()}));
    for (DraftFinding f : d.findings()) {
      texts.add(new String[] {f.id() + " summary", f.summary()});
      texts.add(new String[] {f.id() + " recommendation", f.recommendation()});
    }
    for (String[] t : texts) {
      String word = forbiddenWording(t[1] == null ? "" : t[1]);
      if (word != null) problems.add(t[0] + ": avoid \"" + word + "\" — it implies certification or a guarantee.");
    }
    return problems;
  }

  public static ReportDraft emptyDraft(String jobId, String propertyId, String propertyTitle, String location, String by, String at) {
    return new ReportDraft(jobId, propertyId, propertyTitle, location, null, "", "", "", DEFAULT_BASIS,
        SYSTEMS.stream().map(s -> new DraftSystem(s, null, "")).toList(), List.of(), 1, at, by);
  }

  /** Report findings pre-filled from the inspection: QA then writes the customer wording, estimate and recommendation. */
  public static List<DraftFinding> findingsFromInspection(InspectionDraft draft, List<Checklist.Item> checklist) {
    List<DraftFinding> out = new ArrayList<>();
    for (Checklist.Item item : checklist) {
      InspectionDraft.ItemResult r = draft.results().get(item.id());
      if (r == null || r.severity() == null) continue;
      int photos = r.photoEvidenceIds().size();
      String basis = photos > 0 ? "Inspector observation with " + photos + " photo(s)"
          : !r.noEvidenceReason().isEmpty() ? "Inspector observation; no photo: " + r.noEvidenceReason() : "";
      out.add(new DraftFinding("F-" + item.id(), item.label(), item.category(), "", r.observation(), r.severity(), "MEDIUM", basis,
          "INSPECTOR_OBSERVED", false, null, null, null, "", "NOT_REQUIRED"));
    }
    return out;
  }

  /** A finding whose checklist item no longer has an issue. */
  public record Gone(String id, String title) {}

  /** How a corrected inspection differs from a report draft written before it (InspectionCorrection in inspection-handoff.ts). */
  public record Correction(String submittedAt, List<DraftFinding> added, List<Gone> removed) {}

  public static final String CORRECTION_PROBLEM =
      "The inspection was corrected after this report was last saved. Check the report against it, then save it.";

  /** Null when the report was saved after the latest submission. */
  public static Correction correction(ReportDraft report, InspectionDraft inspection, List<Checklist.Item> checklist) {
    if (inspection.submittedAt() == null
        || !OffsetDateTime.parse(inspection.submittedAt()).isAfter(OffsetDateTime.parse(report.updatedAt()))) return null;
    List<DraftFinding> now = findingsFromInspection(inspection, checklist);
    Set<String> written = report.findings().stream().map(DraftFinding::id).collect(Collectors.toSet());
    Set<String> recorded = now.stream().map(DraftFinding::id).collect(Collectors.toSet());
    Set<String> fromChecklist = checklist.stream().map(c -> "F-" + c.id()).collect(Collectors.toSet());
    return new Correction(inspection.submittedAt(), now.stream().filter(f -> !written.contains(f.id())).toList(),
        report.findings().stream().filter(f -> fromChecklist.contains(f.id()) && !recorded.contains(f.id())).map(f -> new Gone(f.id(), f.title())).toList());
  }

  private static boolean blank(String s) {
    return s == null || s.trim().isEmpty();
  }
}
