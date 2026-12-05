package com.pi.property.domain;

import java.security.SecureRandom;
import java.time.Year;
import java.util.Locale;
import java.util.Map;

/** Platform Property ID (SSOT 13): PI-{CITY}-{YEAR}-{6 digits}. */
public final class PropertyIds {
  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Map<String, String> CITY_CODES = Map.of(
      "indore", "IND", "pune", "PUN", "bengaluru", "BLR", "bangalore", "BLR",
      "mumbai", "MUM", "delhi", "DEL", "hyderabad", "HYD", "chennai", "CHE");
  public static final String PATTERN = "^PI-[A-Z]{3}-\\d{4}-\\d{6}$";

  private PropertyIds() {}

  public static String cityCode(String city) {
    if (city == null) return "IND";
    return CITY_CODES.getOrDefault(city.trim().toLowerCase(Locale.ROOT), "IND");
  }

  public static String next(String city, Year year) {
    return "PI-%s-%d-%06d".formatted(cityCode(city), year.getValue(), RANDOM.nextInt(1_000_000));
  }
}
