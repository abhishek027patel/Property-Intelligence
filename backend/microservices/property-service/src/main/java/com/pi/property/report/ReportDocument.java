package com.pi.property.report;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import tools.jackson.databind.JsonNode;

/**
 * The Property Health Report as plain blocks that the PDF lays out: a port of packages/domain/src/report-document.ts, checked
 * against packages/domain/test/vectors/report-document.json. Coverage, verification and issue status stay three separate
 * things; estimates are ranges and never called quotes; a sample says so first and on every page.
 */
public record ReportDocument(String title, String subtitle, List<Block> blocks, String footer, String fileName) {
  public record Row(String label, String value) {}

  public sealed interface Block {}

  public record Notice(String text) implements Block {}

  public record Heading(String text) implements Block {}

  public record Paragraph(String text, boolean muted) implements Block {}

  public record Bullets(List<String> items) implements Block {}

  public record Facts(List<Row> rows) implements Block {}

  public record Finding(String title, String meta, List<Row> rows, List<String> paragraphs) implements Block {}

  private static final String LIMITS = "Not assessed is not passed: areas that were not assessed or not accessible may have issues. Estimates are "
      + "indicative ranges, not quotes, and quotes are not actual costs. Document review is not a legal title guarantee. This report is not a certification.";
  private static final Map<String, String> SEVERITY = Map.of("CRITICAL", "Critical", "HIGH", "High", "MEDIUM", "Medium", "LOW", "Low");
  private static final Map<String, String> REVIEW = Map.of("NOT_REQUIRED", "Not required", "REQUIRED", "Required before relying on this finding",
      "COMPLETED", "Completed");
  private static final Map<String, String> COVERAGE = Map.of("NOT_ASSESSED", "Not assessed", "NOT_ACCESSIBLE", "Not accessible",
      "LIMITED", "Limited inspection", "ASSESSED", "Assessed");
  private static final Map<String, String> VERIFICATION = Map.of("AI_DETECTED", "AI-detected · awaiting review", "EVIDENCE_RECORDED", "Evidence recorded",
      "INSPECTOR_OBSERVED", "Inspector observed", "PROFESSIONALLY_VERIFIED", "Professionally verified");
  private static final Map<String, String> ISSUE = Map.of("NO_ISSUE_OBSERVED", "No issue observed in assessed area", "ISSUE_IDENTIFIED", "Issue identified",
      "REMEDIATION_RECOMMENDED", "Remediation recommended", "REMEDIATION_IN_PROGRESS", "Remediation in progress",
      "REMEDIATION_COMPLETED", "Remediation completed", "COMPLETION_VERIFIED", "Completion verified", "WARRANTY_VERIFIED", "Warranty verified");
  private static final Map<String, String> CONFIDENCE = Map.of("LOW", "Low confidence", "MEDIUM", "Medium confidence", "HIGH", "High confidence");
  private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
  private static final DateTimeFormatter LONG_DATE = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.ENGLISH);

  /** {@code ws}: the workspace as it was published. */
  public static ReportDocument of(JsonNode ws, Instant generatedAt) {
    JsonNode r = ws.path("report"), p = ws.path("property");
    boolean sample = ws.path("isSample").asBoolean(false);
    List<Block> blocks = new ArrayList<>();
    if (sample) blocks.add(new Notice("SAMPLE DATA. This is an illustrative report for a sample property, not a real inspection."));
    for (JsonNode c : r.path("corrections")) blocks.add(new Notice("Corrected " + longDate(text(c, "at")) + ": " + text(c, "text")));

    blocks.add(new Facts(List.of(
        new Row("Property ID", text(p, "id")),
        new Row("Issued", longDate(text(r, "issuedAt"))),
        new Row("Reviewed by", text(r, "reviewerLabel")),
        new Row("Overall confidence", confidence(r.path("confidence"))),
        new Row("Evidence", text(r, "evidenceCount") + " evidence items, " + text(r, "documentCount") + " documents, " + text(r, "sourceCount") + " sources"))));

    blocks.add(new Heading("Decision signal"));
    blocks.add(new Paragraph(text(r, "decisionSignal"), false));
    if (!text(r, "decisionDetail").isEmpty()) blocks.add(new Paragraph(text(r, "decisionDetail"), false));
    if (!r.path("decisionPoints").isEmpty()) blocks.add(new Bullets(stream(r.path("decisionPoints")).map(JsonNode::asString).toList()));
    section(blocks, "What we know", text(r, "whatWeKnow"));
    section(blocks, "What to do next", text(r, "nextSteps"));

    blocks.add(new Heading("Assessment coverage"));
    blocks.add(new Paragraph("What the inspection covered, system by system. Coverage is separate from what was found.", true));
    blocks.add(new Facts(stream(r.path("systems")).map(s -> {
      int issues = s.path("issueCount").asInt(0);
      return new Row(text(s, "system"), COVERAGE.get(text(s, "coverage")) + (issues == 0 ? "" : " · " + issues + " finding" + (issues == 1 ? "" : "s"))
          + (text(s, "note").isEmpty() ? "" : ". " + text(s, "note")));
    }).toList()));

    JsonNode findings = r.path("findings");
    blocks.add(new Heading("Findings (" + findings.size() + ")"));
    if (findings.isEmpty()) blocks.add(new Paragraph("No issue was observed in the assessed areas. Areas not assessed are listed above.", false));
    for (JsonNode f : findings) blocks.add(finding(f));

    JsonNode ai = r.path("aiSynthesis");
    if (ai.isObject()) {
      blocks.add(new Heading("AI synthesis"));
      blocks.add(new Paragraph("AI-generated and not professionally verified.", true));
      blocks.add(new Paragraph(withoutLastStop(text(ai, "title")) + ". " + text(ai, "text"), false));
    }

    blocks.add(new Heading("Estimated remediation"));
    blocks.add(new Paragraph(range(r.path("remediation")) + ". " + text(r, "remediationNote"), false));
    if (!r.path("actions").isEmpty()) {
      blocks.add(new Heading("Recommended actions"));
      blocks.add(new Bullets(stream(r.path("actions")).sorted(Comparator.comparingDouble(a -> a.path("order").asDouble()))
          .map(a -> text(a, "title") + " (" + text(a, "timing") + "; " + text(a, "type").toLowerCase(Locale.ROOT) + ")").toList()));
    }
    blocks.add(new Heading("Basis and limitations"));
    blocks.add(new Paragraph(text(r, "basis"), false));
    blocks.add(new Paragraph(LIMITS, true));

    return new ReportDocument("Property Health Report", text(p, "title") + " · " + text(p, "location"), blocks,
        "Property Intelligence · " + text(p, "id") + (sample ? " · SAMPLE DATA" : "") + " · Generated " + LONG_DATE.format(generatedAt.atZone(INDIA)),
        "Property-Health-Report-" + text(p, "id").replaceAll("[^A-Za-z0-9-]", "") + ".pdf");
  }

  private static Finding finding(JsonNode f) {
    JsonNode estimate = f.path("estimate"), evidence = f.path("evidence");
    List<Row> rows = new ArrayList<>();
    rows.add(new Row("Severity", SEVERITY.get(text(f, "severity"))));
    rows.add(new Row("Verification", VERIFICATION.get(text(f, "verification"))));
    rows.add(new Row("Issue status", ISSUE.get(text(f, "issue"))));
    rows.add(new Row("Confidence", confidence(f.path("confidence"))));
    rows.add(new Row("Estimate", estimate.isObject() ? range(estimate) + " (platform estimate, not a quote)" : "Needs a vendor quote"));
    if (estimate.isObject() && !text(f, "estimateBasis").isEmpty()) rows.add(new Row("Estimate basis", text(f, "estimateBasis")));
    rows.add(new Row("Professional review", REVIEW.get(text(f, "professionalReview"))));
    rows.add(new Row("Evidence", evidence.isEmpty() ? "None attached" : evidence.size() + " item" + (evidence.size() == 1 ? "" : "s") + ": "
        + stream(evidence).map(e -> text(e, "id")).collect(Collectors.joining(", "))));
    String advice = text(f, "recommendation");
    return new Finding(text(f, "title"),
        Stream.of("id", "system", "location").map(k -> text(f, k)).filter(s -> !s.isEmpty()).collect(Collectors.joining(" · ")), rows,
        Stream.of(text(f, "summary"), advice.isEmpty() ? "" : "Recommendation: " + advice).filter(s -> !s.isEmpty()).toList());
  }

  private static void section(List<Block> blocks, String heading, String text) {
    if (text.isEmpty()) return;
    blocks.add(new Heading(heading));
    blocks.add(new Paragraph(text, false));
  }

  private static String confidence(JsonNode c) {
    return CONFIDENCE.get(text(c, "band")) + ". " + text(c, "basis");
  }

  private static String range(JsonNode r) {
    double min = r.path("min").asDouble(), max = r.path("max").asDouble();
    return min == max ? inr(min) : inr(min) + "–" + inr(max);
  }

  /** formatInr in packages/domain/src/trust.ts. */
  static String inr(double value) {
    if (value >= 1_00_00_000) return "₹" + trim(value / 1_00_00_000, 2) + "Cr";
    if (value >= 1_00_000) return "₹" + trim(value / 1_00_000, 1) + "L";
    if (value >= 1_000) return "₹" + trim(value / 1_000, 0) + "k";
    return "₹" + new BigDecimal(Double.toString(value)).stripTrailingZeros().toPlainString();
  }

  private static String trim(double n, int digits) {
    BigDecimal shown = new BigDecimal(n).setScale(digits, RoundingMode.HALF_UP);
    return (shown.signum() == 0 ? BigDecimal.ZERO : shown.stripTrailingZeros()).toPlainString();
  }

  private static String longDate(String iso) {
    try {
      return LONG_DATE.format(iso.length() == 10 ? LocalDate.parse(iso) : OffsetDateTime.parse(iso).atZoneSameInstant(INDIA));
    } catch (DateTimeException e) {
      return iso;
    }
  }

  private static String withoutLastStop(String s) {
    int end = s.length();
    while (end > 0 && (s.charAt(end - 1) == '.' || Character.isWhitespace(s.charAt(end - 1)))) end--;
    return s.substring(0, end);
  }

  private static String text(JsonNode n, String field) {
    JsonNode v = n.path(field);
    return v.isNull() || v.isMissingNode() ? "" : v.asString();
  }

  private static Stream<JsonNode> stream(JsonNode list) {
    return StreamSupport.stream(list.spliterator(), false);
  }
}
