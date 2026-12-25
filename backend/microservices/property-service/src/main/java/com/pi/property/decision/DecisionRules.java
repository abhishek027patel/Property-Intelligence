package com.pi.property.decision;

import com.pi.property.decision.Decision.Action;
import com.pi.property.decision.Decision.Confidence;
import com.pi.property.decision.Decision.Input;
import com.pi.property.decision.Decision.Line;
import com.pi.property.decision.Decision.Negotiation;
import com.pi.property.decision.Decision.Range;
import com.pi.property.decision.Decision.Risk;
import com.pi.property.domain.Money;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.DoubleStream;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import tools.jackson.databind.JsonNode;

/**
 * The decision engine (SSOT 11, 15, 16): a port of packages/domain/src/decision.ts, checked against
 * packages/domain/test/vectors/decision.json. A missing input is an unknown, never a typical value; ranges stay ranges; a
 * negotiation range needs enough comparable sales and is never a valuation.
 */
public final class DecisionRules {
  static final String VERSION = "decision-rules-2026-12-20";
  private static final int MIN_COMPARABLES = 3, FRESH_MONTHS = 12;
  private static final String NOW = "CASH_NOW", LATER = "FIVE_YEAR";
  private static final Set<String> NOW_TIMINGS = Set.of("Before commitment", "Before occupancy", "Within 6 months");
  private static final Map<String, Integer> FIRMNESS = Map.of("ACTUAL_COST", 3, "ACCEPTED_QUOTE", 2, "PLATFORM_ESTIMATE", 1, "VENDOR_QUOTE", 0);
  private static final List<String> BANDS = List.of("LOW", "MEDIUM", "HIGH");

  private DecisionRules() {}

  /** {@code today}: the date in India. {@code computedAt}: the time for the record. */
  public static Decision decide(JsonNode w, Inputs i, String today, String computedAt) {
    JsonNode report = w.path("report");
    List<JsonNode> findings = list(report.path("findings")), missing = list(w.path("records").path("missingDocuments"));
    Double price = i.agreedPrice() != null ? value(i.agreedPrice()) : value(i.askingPrice());
    String basis = i.agreedPrice() != null ? "AGREED" : i.askingPrice() != null ? "ASKING" : null;
    boolean agreed = "AGREED".equals(basis);
    List<Line> lines = new ArrayList<>();
    List<String> unknowns = new ArrayList<>(), assumptions = new ArrayList<>();
    List<Input> inputs = new ArrayList<>();

    if (price != null) {
      lines.add(line(agreed ? "Purchase price (agreed)" : "Purchase price (asking)", exact(price), NOW,
          agreed ? "The price you agreed with the seller" : "The seller's asking price, before negotiation", "FACT", "YOU_PROVIDED"));
      inputs.add(new Input(agreed ? "Agreed price" : "Asking price", Money.inr(price), "YOU_PROVIDED"));
    } else unknowns.add("The price: add the asking price to see what the property will cost in total.");

    if (price != null && i.stampDutyPercent() != null) {
      double rate = value(i.stampDutyPercent());
      lines.add(line("Stamp duty", exact(price * rate / 100), NOW, Money.number(rate)
          + "% of the price, as you entered it. Rates differ by state and buyer; confirm with your lawyer.", "ESTIMATE", "CALCULATED"));
      inputs.add(new Input("Stamp duty rate", Money.number(rate) + "%", "YOU_PROVIDED"));
    } else unknowns.add("Stamp duty: the rate depends on your state and on you; your lawyer can confirm it.");
    asEntered(lines, unknowns, "Registration", i.registrationInr(), "Registration charges.");
    if (price != null && i.brokeragePercent() != null) {
      double rate = value(i.brokeragePercent());
      lines.add(line("Brokerage", exact(price * rate / 100), NOW, Money.number(rate) + "% of the price, as you entered it", "ESTIMATE", "CALCULATED"));
      inputs.add(new Input("Brokerage", Money.number(rate) + "%", "YOU_PROVIDED"));
    }
    asEntered(lines, unknowns, "Legal and due diligence", i.legalFeesInr(), "Legal and due-diligence fees.");
    asEntered(lines, unknowns, "Society transfer charges and deposits", i.societyChargesInr(), "Society transfer charges and deposits.");

    List<JsonNode> repairs = repairLines(list(w.path("records").path("costs").path("lines")));
    repairLine(lines, repairs.stream().filter(l -> NOW_TIMINGS.contains(text(l, "timing"))).toList(), "Repairs in the first six months", NOW);
    repairLine(lines, repairs.stream().filter(l -> !NOW_TIMINGS.contains(text(l, "timing"))).toList(), "Repairs within five years", LATER);
    List<String> unpriced = findings.stream().filter(f -> f.path("estimate").isNull()).map(f -> text(f, "id"))
        .filter(id -> repairs.stream().noneMatch(l -> text(l, "findingId").equals(id))).toList();
    if (!unpriced.isEmpty()) {
      boolean one = unpriced.size() == 1;
      unknowns.add(unpriced.size() + " finding" + (one ? " needs" : "s need") + " a vendor quote and " + (one ? "is" : "are")
          + " not in the totals: " + String.join(", ", unpriced) + ".");
    }

    budget(lines, "Interiors", i.interiors());
    budget(lines, "Furniture", i.furniture());

    if (i.loan() != null) {
      double amount = value(i.loan().amountInr());
      String terms = Money.inr(amount) + " at " + Money.number(value(i.loan().annualRatePercent())) + "% for " + i.loan().years().intValue() + " years";
      double[] cost = loanInterest(amount, value(i.loan().annualRatePercent()), i.loan().years().intValue(), 60);
      lines.add(line("Loan interest (first five years)", exact(cost[1]), LATER, terms + ": about " + Money.inr(cost[0])
          + " a month. Your lender's figures, fees and rate changes may differ.", "ESTIMATE", "CALCULATED"));
      inputs.add(new Input("Loan", terms, "YOU_PROVIDED"));
      assumptions.add("Loan interest assumes a fixed rate, equal monthly instalments and no prepayment; processing fees are not included.");
    }
    if (i.insurancePerYearInr() != null) {
      double a = value(i.insurancePerYearInr());
      lines.add(line("Home insurance", exact(a * 5), LATER, Money.inr(a) + " a year × 5, as you entered it", "ESTIMATE", "CALCULATED"));
    } else unknowns.add("Home insurance.");
    if (i.maintenancePerMonthInr() != null) {
      double a = value(i.maintenancePerMonthInr());
      lines.add(line("Society maintenance", exact(a * 60), LATER, Money.inr(a) + " a month × 60 months, as you entered it", "ESTIMATE", "CALCULATED"));
    } else unknowns.add("Monthly society maintenance.");
    assumptions.add("Five-year figures use today's amounts, without inflation or rate changes.");

    // Totals leave out optional lines. No total without a price: one without the biggest item would mislead.
    Range cashNow = price == null ? null : total(lines, NOW), running = total(lines, LATER);
    Range fiveYears = cashNow == null ? null : sum(List.of(cashNow, running));
    Range ownFunds = null;
    if (cashNow != null && i.loan() != null) {
      double loan = value(i.loan().amountInr());
      ownFunds = Range.of(Math.max(0, cashNow.low() - loan), Math.max(0, cashNow.high() - loan));
    }

    for (JsonNode s : report.path("systems")) {
      String coverage = text(s, "coverage");
      if (!coverage.equals("NOT_ASSESSED") && !coverage.equals("NOT_ACCESSIBLE")) continue;
      unknowns.add(text(s, "system") + ": " + (coverage.equals("NOT_ACCESSIBLE") ? "not accessible" : "not assessed")
          + ", so its condition is not known. Not assessed is not passed.");
    }
    for (JsonNode d : missing) unknowns.add(text(d, "type") + " not received yet.");
    unknowns.add("Conditions hidden behind walls, floors or furniture that could not be seen during the inspection.");

    List<JsonNode> serious = findings.stream().filter(f -> Set.of("CRITICAL", "HIGH").contains(text(f, "severity"))).toList();
    List<JsonNode> review = findings.stream().filter(f -> text(f, "professionalReview").equals("REQUIRED")).toList();
    List<Risk> risks = new ArrayList<>();
    serious.forEach(f -> risks.add(new Risk(text(f, "title") + " (" + lower(text(f, "severity")) + ").", "FACT", text(f, "id"))));
    review.forEach(f -> risks.add(new Risk(text(f, "title") + ": needs a qualified professional's opinion before you rely on it.", "PROFESSIONAL_OPINION", text(f, "id"))));
    if (!missing.isEmpty()) {
      boolean one = missing.size() == 1;
      risks.add(new Risk(missing.size() + " document" + (one ? " that is" : "s that are") + " usually needed " + (one ? "has" : "have")
          + " not been received. Document review is not a title guarantee.", "FACT", null));
    }

    String reportBand = text(report.path("confidence"), "band");
    Negotiation negotiation = negotiation(findings, missing, i, sum(repairs.stream().map(DecisionRules::rangeOf).toList()), today, reportBand);
    boolean fewSales = negotiation.status().equals("NEED_COMPARABLES");
    if (fewSales) unknowns.add("Comparable sales: " + negotiation.comparableCount() + " of the " + MIN_COMPARABLES + " needed for a negotiation range.");

    List<Action> next = new ArrayList<>();
    for (JsonNode a : report.path("actions")) if (!text(a, "type").equals("Platform estimate")) next.add(advice(text(a, "title") + " (" + text(a, "timing") + ")."));
    if (!unpriced.isEmpty()) next.add(advice("Get vendor quotes for " + String.join(", ", unpriced) + " so the totals are complete."));
    if (!review.isEmpty()) next.add(advice("Arrange the professional reviews the report asks for before committing."));
    if (i.stampDutyPercent() == null) next.add(advice("Ask your lawyer for the stamp duty and registration that apply to you."));
    if (!missing.isEmpty()) next.add(advice("Ask the seller for: " + missing.stream().map(d -> text(d, "type")).collect(Collectors.joining(", ")) + "."));
    if (fewSales) next.add(advice("Add at least " + MIN_COMPARABLES + " recent comparable sales (registry extracts or a broker) to see an indicative negotiation range."));

    long filled = Stream.of(price, i.stampDutyPercent(), i.registrationInr(), i.maintenancePerMonthInr()).filter(Objects::nonNull).count();
    Confidence confidence = new Confidence(lowest(filled == 4 ? "HIGH" : price != null ? "MEDIUM" : "LOW", reportBand), "Report confidence "
        + lower(reportBand) + " (" + text(report.path("confidence"), "basis") + "); " + filled
        + " of 4 key purchase figures entered (price, stamp duty, registration, maintenance)");

    String decision = cashNow == null ? "Add the price to see what this property will cost in total."
        : "At the " + (agreed ? "agreed" : "asking") + " price of " + Money.inr(price) + ", expect about " + show(cashNow)
            + " before and soon after moving in, and " + show(fiveYears) + " over five years.";
    Decision.Record record = new Decision.Record(decision,
        Stream.concat(Stream.of("Report signal: " + text(report, "decisionSignal")), risks.stream().limit(5).map(Risk::text)).toList(),
        Stream.concat(serious.stream().map(f -> text(f, "id")), repairs.stream().map(l -> text(l, "findingId")).filter(s -> !s.isEmpty())).distinct().toList(),
        inputs, assumptions, confidence, VERSION, "The report was " + lower(text(report, "reviewerLabel"))
            + ". The totals and the negotiation view are calculated by rules (" + VERSION + "), not reviewed by a person.", computedAt);

    List<String> excluded = new ArrayList<>(lines.stream().filter(l -> l.optional() != null).map(l -> l.label() + " (optional)").toList());
    excluded.add(i.loan() != null ? "Loan processing fees" : "Loan interest (no loan entered)");
    excluded.add("GST on services");
    excluded.add("Moving and furnishing not entered above");
    return new Decision(price == null ? null : Decision.plain(price), basis, lines, cashNow, running, fiveYears, ownFunds, excluded, negotiation, risks,
        unknowns, next, confidence, record);
  }

  private static Negotiation negotiation(List<JsonNode> findings, List<JsonNode> missing, Inputs i, Range repairs, String today, String reportBand) {
    Double asking = value(i.askingPrice()), area = value(i.areaSqft());
    List<Inputs.Comparable> sales = i.comparables();
    int count = sales.size();
    boolean bySize = area != null && count > 0 && sales.stream().allMatch(c -> c.areaSqft() != null);
    List<String> points = new ArrayList<>();
    findings.stream().filter(f -> !f.path("estimate").isNull() && Set.of("CRITICAL", "HIGH", "MEDIUM").contains(text(f, "severity"))).limit(4)
        .forEach(f -> points.add(text(f, "title") + " (" + text(f, "id") + "): estimated " + Money.range(f.path("estimate").path("min").asDouble(),
            f.path("estimate").path("max").asDouble()) + " to put right. Ask the seller to fix it before the agreement, or to reflect it in the price."));
    missing.stream().limit(3).forEach(d -> points.add("Ask for the " + lower(text(d, "type")) + " before paying a token amount. " + text(d, "why")));
    String formula = bySize
        ? "Comparable price per square foot (lowest to highest) × your area, then minus the estimated repairs; never above the asking price."
        : "Comparable sale prices (lowest to highest), minus the estimated repairs; never above the asking price. Not adjusted for size, floor or age.";
    Number shown = asking == null ? null : Decision.plain(asking);
    if (asking == null) {
      return new Negotiation("NEED_PRICE", null, repairs, count, bySize, null, null, formula, new Confidence("LOW", "No asking price entered"), points);
    }
    if (count < MIN_COMPARABLES) {
      return new Negotiation("NEED_COMPARABLES", shown, repairs, count, bySize, null, null, formula, new Confidence("LOW", count + " comparable sale"
          + (count == 1 ? "" : "s") + " entered; at least " + MIN_COMPARABLES + " are needed for a range"), points);
    }
    double[] values = sales.stream().mapToDouble(c -> bySize ? value(c.price()) / value(c.areaSqft()) * area : value(c.price())).toArray();
    Range sold = Range.of(Math.round(DoubleStream.of(values).min().orElseThrow()), Math.round(DoubleStream.of(values).max().orElseThrow()));
    double high = Math.min(sold.high() - repairs.low(), asking), low = sold.low() - repairs.high();
    boolean fresh = sales.stream().allMatch(c -> monthsBetween(c.date(), today) <= FRESH_MONTHS);
    // The buyer's own comparables, which nobody checked: never High.
    Confidence confidence = new Confidence(lowest(fresh && bySize ? "MEDIUM" : "LOW", reportBand), count
        + " comparable sales as you entered them (not checked by us); " + (bySize ? "compared per square foot" : "not adjusted for size") + "; "
        + (fresh ? "all within " : "some older than ") + FRESH_MONTHS + " months; report confidence " + lower(reportBand));
    if (high < low || high <= 0) return new Negotiation("PRICE_AT_OR_BELOW_RANGE", shown, repairs, count, bySize, sold, null, formula, confidence, points);
    return new Negotiation("AVAILABLE", shown, repairs, count, bySize, sold, Range.of(Math.max(0, Math.round(low)), Math.round(high)), formula, confidence, points);
  }

  /** The monthly instalment and the interest of the first months of a reducing-balance loan. */
  static double[] loanInterest(double amount, double ratePercent, int years, int months) {
    int n = years * 12;
    double r = ratePercent / 1200, growth = Math.pow(1 + r, n);
    double emi = r == 0 ? amount / n : amount * r * growth / (growth - 1);
    double balance = amount, interest = 0;
    for (int m = 0; m < Math.min(months, n); m++) {
      double due = balance * r;
      interest += due;
      balance -= emi - due;
    }
    return new double[] {Math.round(emi), Math.round(interest)};
  }

  /** One line per finding, the firmest: actual cost, then an accepted quote, then our estimate. A quote not chosen is not a cost. */
  private static List<JsonNode> repairLines(List<JsonNode> lines) {
    Map<String, JsonNode> best = new LinkedHashMap<>();
    List<JsonNode> loose = new ArrayList<>();
    for (JsonNode l : lines) {
      if (text(l, "source").equals("VENDOR_QUOTE")) continue;
      if (text(l, "findingId").isEmpty()) loose.add(l);
      else best.merge(text(l, "findingId"), l, (a, b) -> FIRMNESS.get(text(b, "source")) > FIRMNESS.get(text(a, "source")) ? b : a);
    }
    return Stream.of(best.values(), loose).flatMap(Collection::stream).toList();
  }

  private static void repairLine(List<Line> lines, List<JsonNode> repairs, String label, String horizon) {
    if (repairs.isEmpty()) return;
    Function<JsonNode, String> source = l -> FIRMNESS.get(text(l, "source")) > 1 ? text(l, "source") : "PLATFORM_ESTIMATE";
    String firmest = repairs.stream().allMatch(l -> source.apply(l).equals("ACTUAL_COST")) ? "ACTUAL_COST"
        : repairs.stream().anyMatch(l -> source.apply(l).equals("PLATFORM_ESTIMATE")) ? "PLATFORM_ESTIMATE" : "ACCEPTED_QUOTE";
    lines.add(line(label, sum(repairs.stream().map(DecisionRules::rangeOf).toList()), horizon, repairs.size() + " item" + (repairs.size() == 1 ? "" : "s")
        + " from the report: " + repairs.stream().map(l -> text(l, "findingId").isEmpty() ? text(l, "label") : text(l, "findingId")).collect(Collectors.joining(", "))
        + ". An estimate is not a quote.", firmest.equals("PLATFORM_ESTIMATE") ? "ESTIMATE" : "FACT", firmest));
  }

  private static void asEntered(List<Line> lines, List<String> unknowns, String label, BigDecimal amount, String unknown) {
    if (amount == null) unknowns.add(unknown);
    else lines.add(line(label, exact(value(amount)), NOW, "As you entered it", "FACT", "YOU_PROVIDED"));
  }

  private static void budget(List<Line> lines, String label, Inputs.Budget b) {
    if (b != null) lines.add(new Line(label, Range.of(value(b.min()), value(b.max())), NOW, "Your budget. Optional, so not in the totals.", true, "ESTIMATE", "YOU_PROVIDED"));
  }

  private static Line line(String label, Range range, String horizon, String basis, String kind, String source) {
    return new Line(label, range, horizon, basis, null, kind, source);
  }

  private static Action advice(String text) {
    return new Action(text, "RECOMMENDATION");
  }

  private static Range exact(double v) {
    return Range.of(Math.round(v), Math.round(v));
  }

  private static Range rangeOf(JsonNode costLine) {
    return Range.of(costLine.path("range").path("min").asDouble(), costLine.path("range").path("max").asDouble());
  }

  private static Range sum(List<Range> ranges) {
    double min = 0, max = 0;
    for (Range r : ranges) {
      min += r.low();
      max += r.high();
    }
    return Range.of(min, max);
  }

  private static Range total(List<Line> lines, String horizon) {
    return sum(lines.stream().filter(l -> l.horizon().equals(horizon) && l.optional() == null).map(Line::range).toList());
  }

  private static String show(Range r) {
    return Money.range(r.low(), r.high());
  }

  private static String lowest(String a, String b) {
    return BANDS.get(Math.max(0, Math.min(BANDS.indexOf(a), BANDS.indexOf(b))));
  }

  private static int monthsBetween(String from, String to) {
    LocalDate a = LocalDate.parse(from), b = LocalDate.parse(to);
    return (b.getYear() - a.getYear()) * 12 + b.getMonthValue() - a.getMonthValue();
  }

  private static String lower(String s) {
    return s.toLowerCase(Locale.ROOT);
  }

  private static Double value(BigDecimal n) {
    return n == null ? null : n.doubleValue();
  }

  private static String text(JsonNode n, String field) {
    JsonNode v = n.path(field);
    return v.isNull() || v.isMissingNode() ? "" : v.asString();
  }

  private static List<JsonNode> list(JsonNode n) {
    return StreamSupport.stream(n.spliterator(), false).toList();
  }
}
