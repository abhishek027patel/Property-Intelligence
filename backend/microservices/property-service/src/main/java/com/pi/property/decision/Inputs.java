package com.pi.property.decision;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/** What the buyer tells us about the purchase (DecisionInputs in packages/domain/src/decision.ts). Null: not known. */
public record Inputs(
    @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal askingPrice,
    @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal agreedPrice,
    @DecimalMin(value = "0", inclusive = false) @DecimalMax("1000000") BigDecimal areaSqft,
    @DecimalMin("0") @DecimalMax("100") BigDecimal stampDutyPercent,
    @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal registrationInr,
    @DecimalMin("0") @DecimalMax("100") BigDecimal brokeragePercent,
    @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal legalFeesInr,
    @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal societyChargesInr,
    @Valid Budget interiors,
    @Valid Budget furniture,
    @Valid Loan loan,
    @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal insurancePerYearInr,
    @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal maintenancePerMonthInr,
    @NotNull @Size(max = 20) List<@NotNull @Valid Comparable> comparables) {

  public record Budget(@NotNull @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal min,
      @NotNull @DecimalMin("0") @DecimalMax("1000000000000") BigDecimal max) {}

  public record Loan(@NotNull @DecimalMin(value = "0", inclusive = false) @DecimalMax("1000000000000") BigDecimal amountInr,
      @NotNull @DecimalMin("0") @DecimalMax("50") BigDecimal annualRatePercent,
      @NotNull @DecimalMin("1") @DecimalMax("40") @Digits(integer = 2, fraction = 0) BigDecimal years) {}

  /** A sale the buyer found. Shown as given; we do not check it. */
  public record Comparable(@NotNull @DecimalMin(value = "0", inclusive = false) @DecimalMax("1000000000000") BigDecimal price,
      @DecimalMin(value = "0", inclusive = false) @DecimalMax("1000000") BigDecimal areaSqft,
      @NotNull @Pattern(regexp = "\\d{4}-\\d{2}-\\d{2}") String date, @NotNull @Size(min = 1, max = 200) String source) {
    public Comparable {
      if (source != null) source = source.strip();
    }
  }

  static final Inputs NONE = new Inputs(null, null, null, null, null, null, null, null, null, null, null, null, null, List.of());

  /** What the form's own limits cannot see, in plain words; empty when the figures can be saved. */
  List<String> problems(String today) {
    List<String> out = new ArrayList<>();
    if (tooMuch(askingPrice) || zero(askingPrice)) out.add("The asking price must be a positive amount in rupees.");
    if (tooMuch(agreedPrice) || zero(agreedPrice)) out.add("The agreed price must be a positive amount in rupees.");
    if (areaSqft != null && areaSqft.doubleValue() >= 1e6) out.add("The area must be a positive number of square feet.");
    amount(out, "Registration", registrationInr);
    amount(out, "Legal fees", legalFeesInr);
    amount(out, "Society charges", societyChargesInr);
    amount(out, "Insurance", insurancePerYearInr);
    amount(out, "Maintenance", maintenancePerMonthInr);
    if (upsideDown(interiors)) out.add("Interiors must be a range with the lower amount first.");
    if (upsideDown(furniture)) out.add("Furniture must be a range with the lower amount first.");
    if (loan != null) {
      if (tooMuch(loan.amountInr())) out.add("The loan amount must be a positive amount in rupees.");
      BigDecimal price = agreedPrice != null ? agreedPrice : askingPrice;
      if (price != null && loan.amountInr().compareTo(price) > 0) out.add("The loan cannot be more than the price.");
    }
    for (int i = 0; i < comparables.size(); i++) {
      Comparable c = comparables.get(i);
      String at = "Comparable " + (i + 1);
      if (tooMuch(c.price())) out.add(at + ": the price must be a positive amount in rupees.");
      if (c.areaSqft() != null && c.areaSqft().doubleValue() >= 1e6) out.add(at + ": the area must be a positive number of square feet.");
      if (c.date().compareTo(today) > 0) out.add(at + ": the sale date must be a real date, not in the future.");
    }
    return out;
  }

  private static void amount(List<String> out, String label, BigDecimal v) {
    if (tooMuch(v)) out.add(label + " must be zero or a positive amount in rupees.");
  }

  private static boolean zero(BigDecimal v) {
    return v != null && v.signum() == 0;
  }

  private static boolean tooMuch(BigDecimal v) {
    return v != null && v.doubleValue() >= 1e12;
  }

  private static boolean upsideDown(Budget b) {
    return b != null && (tooMuch(b.min()) || tooMuch(b.max()) || b.min().compareTo(b.max()) > 0);
  }
}
