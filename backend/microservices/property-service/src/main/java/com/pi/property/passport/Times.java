package com.pi.property.passport;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

/** Times as text of one length, like JavaScript's toISOString, so that they sort and compare as text. */
public final class Times {
  private static final DateTimeFormatter ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

  private Times() {}

  public static String iso(Instant at) {
    return ISO.format(at);
  }

  public static String now() {
    return iso(Instant.now());
  }

  public static LocalDate todayInIndia() {
    return LocalDate.now(ZoneId.of("Asia/Kolkata"));
  }
}
