package com.pi.property.decision;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/** The worked-out decision (Decision in packages/domain/src/decision.ts): every figure says what it is and where it came from. */
public record Decision(Number price, String priceBasis, List<Line> lines, Range cashNow, Range fiveYearRunning, Range fiveYearTotal,
    Range ownFundsNow, List<String> excluded, Negotiation negotiation, List<Risk> risks, List<String> unknowns, List<Action> nextActions,
    Confidence confidence, Record record) {

  public record Range(Number min, Number max) {
    static Range of(double min, double max) {
      return new Range(plain(min), plain(max));
    }

    double low() { return min.doubleValue(); }
    double high() { return max.doubleValue(); }
  }

  public record Line(String label, Range range, String horizon, String basis, @JsonInclude(JsonInclude.Include.NON_NULL) Boolean optional,
      String kind, String source) {}

  public record Confidence(String band, String basis) {}

  public record Negotiation(String status, Number askingPrice, Range remediation, int comparableCount, boolean sizeAdjusted, Range comparableRange,
      Range indicativeRange, String formula, Confidence confidence, List<String> discussionPoints) {}

  public record Risk(String text, String kind, @JsonInclude(JsonInclude.Include.NON_NULL) String findingId) {}

  public record Action(String text, String kind) {}

  public record Input(String label, String value, String source) {}

  public record Record(String decision, List<String> why, List<String> evidence, List<Input> inputs, List<String> assumptions, Confidence confidence,
      String rulesVersion, String humanReview, String computedAt) {}

  /** Whole amounts without a decimal point in the JSON. */
  static Number plain(double n) {
    return n == Math.rint(n) ? (Number) (long) n : (Number) n;
  }
}
