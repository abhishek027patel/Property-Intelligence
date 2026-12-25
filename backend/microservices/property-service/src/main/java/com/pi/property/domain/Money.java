package com.pi.property.domain;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** Rupees in short, as everywhere on the platform (formatInr in packages/domain/src/trust.ts). */
public final class Money {
  private Money() {}

  public static String inr(double value) {
    if (value >= 1_00_00_000) return "₹" + trim(value / 1_00_00_000, 2) + "Cr";
    if (value >= 1_00_000) return "₹" + trim(value / 1_00_000, 1) + "L";
    if (value >= 1_000) return "₹" + trim(value / 1_000, 0) + "k";
    return "₹" + number(value);
  }

  public static String range(double min, double max) {
    return min == max ? inr(min) : inr(min) + "–" + inr(max);
  }

  /** A number as a person writes it: 6, not 6.0. */
  public static String number(double value) {
    return value == 0 ? "0" : new BigDecimal(Double.toString(value)).stripTrailingZeros().toPlainString();
  }

  private static String trim(double n, int digits) {
    BigDecimal shown = new BigDecimal(n).setScale(digits, RoundingMode.HALF_UP);
    return (shown.signum() == 0 ? BigDecimal.ZERO : shown.stripTrailingZeros()).toPlainString();
  }
}
