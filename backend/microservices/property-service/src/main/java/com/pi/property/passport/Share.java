package com.pi.property.passport;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * A link that shows one named person the Passport for a set time (packages/domain/src/passport-sharing.ts). The secret is
 * shown once and never stored, only its hash. The view log keeps times, no addresses or device details.
 */
public record Share(String id, String propertyId, String ownerId, String recipientName, String relationship, String scope, boolean includeDocuments,
    String createdAt, String expiresAt, String revokedAt, String tokenHash, int viewCount, List<String> views, String status) {
  public static final String RELATIONSHIPS = "Buyer|Lender|Broker|Tenant|Insurer|Lawyer|Family|Other";
  public static final String SCOPES = "PASSPORT|PASSPORT_AND_REPORT";
  static final int MAX_ACTIVE = 10;
  private static final int VIEW_LOG = 50;
  private static final List<Integer> DAYS = List.of(1, 7, 30, 90);
  private static final Pattern CONTACT = Pattern.compile("@|\\d{6,}");

  /** What the owner sees: never the hash. */
  public record View(String id, String propertyId, String recipientName, String relationship, String scope, boolean includeDocuments, String createdAt,
      String expiresAt, String revokedAt, int viewCount, List<String> views, String shareStatus) {}

  public View view(String now) {
    return new View(id, propertyId, recipientName, relationship, scope, includeDocuments, createdAt, expiresAt, revokedAt, viewCount, views, statusAt(now));
  }

  String statusAt(String now) {
    return revokedAt != null ? "REVOKED" : expiresAt.compareTo(now) <= 0 ? "EXPIRED" : "ACTIVE";
  }

  static String expiry(String createdAt, int days) {
    return Times.iso(Instant.parse(createdAt).plus(days, ChronoUnit.DAYS));
  }

  static List<String> problems(String name, int days, boolean consent) {
    List<String> out = new ArrayList<>();
    if (name.length() < 2 || name.length() > 80) out.add("Say who you are sharing with (2 to 80 characters).");
    if (CONTACT.matcher(name).find()) out.add("Use the recipient's name only, not an e-mail address or phone number.");
    if (!DAYS.contains(days)) out.add("Choose how long the link works: 1, 7, 30, 90 days.");
    if (!consent) out.add("Confirm that you want to share this with this person.");
    return out;
  }

  Share revoked(String at) {
    return new Share(id, propertyId, ownerId, recipientName, relationship, scope, includeDocuments, createdAt, expiresAt, at, tokenHash, viewCount, views, status);
  }

  /** Newest first, capped; the count goes on. */
  Share viewed(String at) {
    return new Share(id, propertyId, ownerId, recipientName, relationship, scope, includeDocuments, createdAt, expiresAt, revokedAt, tokenHash,
        viewCount + 1, Stream.concat(Stream.of(at), views.stream()).limit(VIEW_LOG).toList(), status);
  }

  Share movedTo(String property) {
    return new Share(id, property, ownerId, recipientName, relationship, scope, includeDocuments, createdAt, expiresAt, revokedAt, tokenHash, viewCount, views, status);
  }

  /** Account deletion: withdrawn, without the recipient's name and the view log. */
  Share erased(String pseudonym, String at) {
    return new Share(id, propertyId, pseudonym, "", relationship, scope, includeDocuments, createdAt, expiresAt, revokedAt == null ? at : revokedAt,
        tokenHash, viewCount, List.of(), "ERASED");
  }
}
