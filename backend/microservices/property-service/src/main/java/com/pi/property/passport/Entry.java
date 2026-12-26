package com.pi.property.passport;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * What an owner added to the Passport after the report (packages/domain/src/passport-entries.ts): a repair, a renovation,
 * maintenance or a warranty. Owner reported until staff have checked it against an attached document.
 */
public record Entry(String id, String propertyId, String ownerId, String createdAt, String date, String kind, String title, String provider,
    BigDecimal actualCost, String warranty, List<String> documentIds, String verification, String verifiedBy, String verifiedAt,
    String verificationNote, String status) {
  public static final String KINDS = "Repair|Renovation|Maintenance|Warranty";
  private static final BigDecimal MOST = BigDecimal.valueOf(100_000_000);

  Entry withStatus(String next) {
    return new Entry(id, propertyId, ownerId, createdAt, date, kind, title, provider, actualCost, warranty, documentIds, verification,
        verifiedBy, verifiedAt, verificationNote, next);
  }

  Entry verified(String level, String by, String at, String note) {
    return new Entry(id, propertyId, ownerId, createdAt, date, kind, title, provider, actualCost, warranty, documentIds, level, by, at, note, status);
  }

  Entry costing(BigDecimal paid) {
    return new Entry(id, propertyId, ownerId, createdAt, date, kind, title, provider, paid, warranty, documentIds, verification,
        verifiedBy, verifiedAt, verificationNote, status);
  }

  Entry movedTo(String property) {
    return new Entry(id, property, ownerId, createdAt, date, kind, title, provider, actualCost, warranty, documentIds, verification,
        verifiedBy, verifiedAt, verificationNote, status);
  }

  /** Account deletion: the owner's content goes. */
  Entry erased(String pseudonym) {
    return new Entry(id, propertyId, pseudonym, createdAt, date, kind, "Erased", null, null, null, List.of(), verification, verifiedBy, verifiedAt,
        null, "ERASED");
  }

  /** Everything wrong with an entry, in plain words. */
  static List<String> problems(LocalDate date, String kind, String title, BigDecimal actualCost, String warranty, List<String> documentIds,
      LocalDate today, Set<String> known) {
    List<String> out = new ArrayList<>();
    if (date.isAfter(today)) out.add("The date is in the future. Add work once it is done.");
    else if (date.isBefore(LocalDate.of(1950, 1, 1))) out.add("The date looks too early.");
    if (title.length() < 5) out.add("Say briefly what was done.");
    if (actualCost != null && (actualCost.signum() <= 0 || actualCost.compareTo(MOST) > 0)) out.add("The amount paid must be a positive amount in rupees.");
    if (kind.equals("Warranty") && warranty == null) out.add("Say what the warranty covers and until when.");
    if (!known.containsAll(documentIds)) out.add("Attach only documents uploaded to this property.");
    return out;
  }

  /** Why staff cannot record this check, or null. */
  String verifyProblem(String level, String note) {
    if (!status.equals("ACTIVE")) return "This entry was withdrawn or erased.";
    if (level.equals("DOCUMENT_RECORDED") && documentIds.isEmpty()) return "Only an entry with an attached document can be marked as document recorded.";
    return note.length() < 5 ? "Say what you checked." : null;
  }
}
