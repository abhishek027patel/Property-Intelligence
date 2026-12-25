package com.pi.property.passport;

import com.pi.property.api.ApiProblem;
import com.pi.property.api.PropertyService;
import com.pi.property.audit.AuditDetail;
import com.pi.property.domain.Property;
import com.pi.property.readmodel.DocumentView;
import com.pi.property.readmodel.DocumentViewRepository;
import com.pi.property.readmodel.Workspace;
import com.pi.property.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Base64;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The Property Passport (SSOT 12, 59, 130.11): the owner adds work done after the report, shares the Passport with a named
 * person for a set time and asks for corrections; staff with documents.review check entries and decide on corrections.
 */
@RestController
public class PassportController {
  private static final SecureRandom RANDOM = new SecureRandom();

  private final PassportService passport;
  private final PropertyService properties;
  private final EntryRepository entries;
  private final ShareRepository shares;
  private final CorrectionRepository corrections;
  private final DocumentViewRepository documents;
  private final ObjectMapper mapper;
  /** Where the customer site serves shared links. */
  private final String site;
  private final long waitMs;

  public PassportController(PassportService passport, PropertyService properties, EntryRepository entries, ShareRepository shares,
      CorrectionRepository corrections, DocumentViewRepository documents, ObjectMapper mapper,
      @Value("${app.customer-url:http://localhost:3000}") String site, @Value("${app.documents.wait-ms:3000}") long waitMs) {
    this.passport = passport;
    this.properties = properties;
    this.entries = entries;
    this.shares = shares;
    this.corrections = corrections;
    this.documents = documents;
    this.mapper = mapper;
    this.site = site.replaceAll("/+$", "");
    this.waitMs = waitMs;
  }

  public record EntryBody(@NotNull @Pattern(regexp = "\\d{4}-\\d{2}-\\d{2}") String date, @NotNull @Pattern(regexp = Entry.KINDS) String kind, @NotNull @Size(max = 160) String title,
      @Size(max = 120) String provider, BigDecimal actualCost, @Size(max = 300) String warranty,
      @NotNull @Size(max = 10) List<@NotNull @Size(max = 80) String> documentIds) {
    public EntryBody {
      provider = trimmed(provider);
      warranty = trimmed(warranty);
    }

    private static String trimmed(String s) {
      return s == null || s.isBlank() ? null : s.strip();
    }
  }

  public record VerifyBody(@NotNull @Pattern(regexp = "OWNER_REPORTED|DOCUMENT_RECORDED") String level, @NotNull @Size(max = 600) String note) {}

  public record ShareBody(@NotNull @Size(max = 80) String recipientName, @NotNull @Pattern(regexp = Share.RELATIONSHIPS) String relationship,
      @NotNull @Pattern(regexp = Share.SCOPES) String scope, @NotNull Boolean includeDocuments, @NotNull Integer days, @NotNull Boolean consent) {}

  public record NewShare(Share.View share, String url) {}

  public record CorrectionBody(@NotNull @Size(min = 1, max = 80) String eventId, @NotNull @Size(max = 1200) String text,
      @NotNull @Size(max = 5) List<@NotNull @Size(max = 80) String> documentIds) {}

  public record DecisionBody(@NotNull @Pattern(regexp = "ACCEPTED|DECLINED") String decision, @NotNull @Size(max = 600) String note) {}

  /* ---------- Owner: entries ---------- */

  @PostMapping("/v1/properties/{propertyId}/passport/entries")
  @ResponseStatus(HttpStatus.CREATED)
  public Entry add(@PathVariable String propertyId, @Valid @RequestBody EntryBody body, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    String title = body.title().strip();
    List<String> docs = body.documentIds().stream().distinct().toList();
    refuse("invalid-passport-entry", "The record is not complete", "entry", Entry.problems(day(body.date()), body.kind(), title, body.actualCost(),
        body.warranty(), docs, Times.todayInIndia(), uploaded(propertyId, docs)));
    Entry entry = new Entry(newId("PE-"), propertyId, actor.id(), Times.now(), body.date(), body.kind(), title, body.provider(),
        body.actualCost(), body.warranty(), docs, "OWNER_REPORTED", null, null, null, "ACTIVE");
    Entry saved = passport.save(new EntryRow(entry), entry, "PassportEntryAdded",
        AuditDetail.fields("propertyId", propertyId, "kind", entry.kind(), "documents", docs.size()));
    AuditDetail.describe("Passport entry added by the owner", "passport-entry", saved.id(), null,
        AuditDetail.fields("propertyId", propertyId, "kind", saved.kind()));
    return saved;
  }

  @PostMapping("/v1/properties/{propertyId}/passport/entries/{entryId}/withdraw")
  public Entry withdraw(@PathVariable String propertyId, @PathVariable String entryId, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    EntryRow row = entries.findById(entryId).filter(r -> r.body().propertyId().equals(propertyId) && r.body().ownerId().equals(actor.id())
        && r.body().status().equals("ACTIVE")).orElseThrow(() -> ApiProblem.notFound("Passport entry " + entryId));
    Entry saved = passport.save(row, row.body().withStatus("WITHDRAWN"), "PassportEntryWithdrawn", AuditDetail.fields("propertyId", propertyId));
    AuditDetail.describe("Passport entry withdrawn by the owner", "passport-entry", entryId, null, null);
    return saved;
  }

  /* ---------- Staff: check entries ---------- */

  @GetMapping("/v1/admin/passport/entries")
  public List<Entry> all(HttpServletRequest request) {
    Actor.from(request).require("documents.review");
    return entries.findByStatus("ACTIVE").stream().map(EntryRow::body).sorted(Comparator.comparing(Entry::createdAt).reversed()).toList();
  }

  @PutMapping("/v1/admin/passport/entries/{entryId}/verification")
  public Entry verify(@PathVariable String entryId, @Valid @RequestBody VerifyBody body, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("documents.review");
    EntryRow row = entries.findById(entryId).orElseThrow(() -> ApiProblem.notFound("Passport entry " + entryId));
    Entry before = row.body();
    String problem = before.verifyProblem(body.level(), body.note().strip());
    if (problem != null) throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "invalid-verification", "Cannot record the check", problem);
    Entry saved = passport.save(row, before.verified(body.level(), who(actor), Times.now(), body.note().strip()), "PassportEntryVerified",
        AuditDetail.fields("level", body.level()));
    AuditDetail.describe(body.level().equals("DOCUMENT_RECORDED") ? "Passport entry marked document recorded" : "Passport entry set back to owner reported",
        "passport-entry", entryId, AuditDetail.fields("verification", before.verification()), AuditDetail.fields("verification", saved.verification()));
    return saved;
  }

  /* ---------- Owner: links ---------- */

  @GetMapping("/v1/properties/{propertyId}/passport/shares")
  public ResponseEntity<List<Share.View>> links(@PathVariable String propertyId, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    String now = Times.now();
    return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(live(propertyId, actor).stream()
        .sorted(Comparator.comparing(Share::createdAt).reversed()).map(s -> s.view(now)).toList());
  }

  @PostMapping("/v1/properties/{propertyId}/passport/shares")
  public ResponseEntity<NewShare> share(@PathVariable String propertyId, @Valid @RequestBody ShareBody body, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    report(propertyId, "Nothing to share yet", "A Passport can be shared once the property has a delivered report.");
    String name = body.recipientName().strip();
    refuse("invalid-share", "The link cannot be created", "share", Share.problems(name, body.days(), body.consent()));
    String now = Times.now();
    if (live(propertyId, actor).stream().filter(s -> s.statusAt(now).equals("ACTIVE")).count() >= Share.MAX_ACTIVE) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "too-many-shares", "Too many active links",
          "Withdraw a link first: up to " + Share.MAX_ACTIVE + " can be active at once.");
    }
    byte[] secret = new byte[32];
    RANDOM.nextBytes(secret);
    String token = Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
    Share share = new Share(newId("SH-"), propertyId, actor.id(), name, body.relationship(), body.scope(), body.includeDocuments(), now,
        Share.expiry(now, body.days()), null, hash(token), 0, List.of(), "LIVE");
    // Events and the audit log carry the scope, never the recipient's name or the secret.
    passport.save(new ShareRow(share), share, "PassportShared", AuditDetail.fields("propertyId", propertyId, "scope", share.scope(),
        "includeDocuments", share.includeDocuments(), "days", body.days()));
    AuditDetail.describe("Passport link created by the owner", "passport-share", share.id(), null, AuditDetail.fields("propertyId", propertyId,
        "scope", share.scope(), "includeDocuments", share.includeDocuments(), "expiresAt", share.expiresAt()));
    // The secret is given once, here; only its hash is kept.
    return ResponseEntity.status(HttpStatus.CREATED).header("Cache-Control", "private, no-store")
        .body(new NewShare(share.view(now), site + "/shared/passport/" + token));
  }

  @PostMapping("/v1/properties/{propertyId}/passport/shares/{shareId}/revoke")
  public Share.View revoke(@PathVariable String propertyId, @PathVariable String shareId, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    ShareRow row = shares.findById(shareId).filter(r -> r.body().propertyId().equals(propertyId) && r.body().ownerId().equals(actor.id())
        && r.body().status().equals("LIVE")).orElseThrow(() -> ApiProblem.notFound("Link " + shareId));
    String now = Times.now();
    if (row.body().revokedAt() != null) return row.body().view(now);
    Share saved = passport.save(row, row.body().revoked(now), "PassportShareRevoked", AuditDetail.fields("propertyId", propertyId));
    AuditDetail.describe("Passport link withdrawn by the owner", "passport-share", shareId, null, null);
    return saved.view(now);
  }

  /** The person with the link: no account, so the secret is the only key. */
  @GetMapping("/v1/shared/passport/{token}")
  public JsonNode open(@PathVariable String token, HttpServletResponse response) {
    // Also on a refusal: the address holds the secret, so it must not be stored, passed on or indexed.
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Robots-Tag", "noindex, nofollow");
    ShareRow row = shares.findByTokenHash(hash(token)).filter(r -> r.body().status().equals("LIVE")).orElseThrow(() -> ApiProblem.notFound("Link"));
    Share share = row.body();
    String now = Times.now();
    Workspace workspace = share.statusAt(now).equals("ACTIVE") ? properties.workspace(share.propertyId()).orElse(null) : null;
    if (workspace == null) {
      throw new ApiProblem(HttpStatus.GONE, "share-unavailable", "This link no longer works", "The owner withdrew it or it has expired. Ask them for a new link.");
    }
    JsonNode view = SharedPassport.of(mapper, mapper.readTree(properties.workspaceBody(workspace)), share);
    try {
      passport.save(row, share.viewed(now), "PassportShareViewed", AuditDetail.fields("propertyId", share.propertyId()));
    } catch (OptimisticLockingFailureException e) {
      // Two views at the same moment: the second is not written down, rather than failing the page.
    }
    return view;
  }

  /* ---------- Owner: corrections ---------- */

  @GetMapping("/v1/properties/{propertyId}/passport/corrections")
  public List<Correction> mine(@PathVariable String propertyId, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    return corrections.findByPropertyIdAndOwnerId(propertyId, actor.id()).stream().map(CorrectionRow::body)
        .sorted(Comparator.comparing(Correction::createdAt).reversed()).toList();
  }

  @PostMapping("/v1/properties/{propertyId}/passport/corrections")
  @ResponseStatus(HttpStatus.CREATED)
  public Correction ask(@PathVariable String propertyId, @Valid @RequestBody CorrectionBody body, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    Workspace w = report(propertyId, "No Passport yet", "Corrections can be requested once the property has a delivered report.");
    JsonNode event = null;
    for (JsonNode e : mapper.readTree(w.getBody()).path("records").path("passport")) if (e.path("id").asString().equals(body.eventId())) event = e;
    String text = body.text().strip();
    List<String> docs = body.documentIds().stream().distinct().toList();
    List<String> problems = Correction.problems(event, text, docs, uploaded(propertyId, docs));
    if (corrections.existsByPropertyIdAndEventIdAndStatus(propertyId, body.eventId(), "OPEN")) {
      problems.add("There is already an open request for this record; wait for our reply or withdraw it.");
    }
    refuse("invalid-correction", "The request is not complete", "correction", problems);
    Correction c = new Correction(newId("PC-"), propertyId, actor.id(), body.eventId(), event.path("title").asString(body.eventId()), text, docs,
        "OPEN", Times.now(), null, null, null);
    Correction saved = passport.save(new CorrectionRow(c), c, "PassportCorrectionRequested",
        AuditDetail.fields("propertyId", propertyId, "eventId", c.eventId()));
    AuditDetail.describe("Passport correction requested by the owner", "passport-correction", c.id(), null,
        AuditDetail.fields("propertyId", propertyId, "eventId", c.eventId()));
    return saved;
  }

  @PostMapping("/v1/properties/{propertyId}/passport/corrections/{correctionId}/withdraw")
  public Correction takeBack(@PathVariable String propertyId, @PathVariable String correctionId, HttpServletRequest request) {
    Actor actor = owner(request, propertyId);
    CorrectionRow row = corrections.findById(correctionId).filter(r -> r.body().propertyId().equals(propertyId) && r.body().ownerId().equals(actor.id()))
        .orElseThrow(() -> ApiProblem.notFound("Correction " + correctionId));
    if (!row.body().status().equals("OPEN")) {
      throw new ApiProblem(HttpStatus.CONFLICT, "already-decided", "Already decided", "Only a request still waiting can be withdrawn.");
    }
    return passport.save(row, row.body().withStatus("WITHDRAWN"), "PassportCorrectionWithdrawn", AuditDetail.fields("propertyId", propertyId));
  }

  /* ---------- Staff: decide ---------- */

  @GetMapping("/v1/admin/passport/corrections")
  public List<Correction> open(HttpServletRequest request) {
    Actor.from(request).require("documents.review");
    return corrections.findByStatus("OPEN").stream().map(CorrectionRow::body).sorted(Comparator.comparing(Correction::createdAt)).toList();
  }

  @PostMapping("/v1/admin/passport/corrections/{correctionId}/decision")
  public Correction decide(@PathVariable String correctionId, @Valid @RequestBody DecisionBody body, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("documents.review");
    CorrectionRow row = corrections.findById(correctionId).orElseThrow(() -> ApiProblem.notFound("Correction " + correctionId));
    String problem = row.body().decisionProblem(body.decision(), body.note().strip());
    if (problem != null) throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "invalid-decision", "Cannot record the decision", problem);
    Correction saved = passport.save(row, row.body().decided(body.decision(), Times.now(), who(actor), body.note().strip()), "PassportCorrectionDecided",
        AuditDetail.fields("propertyId", row.body().propertyId(), "decision", body.decision()));
    AuditDetail.describe(body.decision().equals("ACCEPTED") ? "Passport correction accepted" : "Passport correction declined", "passport-correction",
        correctionId, null, AuditDetail.fields("decision", body.decision(), "eventId", saved.eventId()));
    return saved;
  }

  /* ---------- Shared ---------- */

  /** The signed-in customer, who must own the property; anyone else gets "not found". */
  private Actor owner(HttpServletRequest request, String propertyId) {
    Actor actor = Actor.from(request).requireRole("customer");
    properties.find(propertyId).map(Property::getCreatedBy).filter(actor.id()::equals).orElseThrow(() -> ApiProblem.notFound("Property " + propertyId));
    return actor;
  }

  private Workspace report(String propertyId, String title, String detail) {
    return properties.workspace(propertyId).filter(w -> !w.isSample())
        .orElseThrow(() -> new ApiProblem(HttpStatus.CONFLICT, "no-report-yet", title, detail));
  }

  private List<Share> live(String propertyId, Actor actor) {
    return shares.findByPropertyIdAndOwnerIdAndStatus(propertyId, actor.id(), "LIVE").stream().map(ShareRow::body).toList();
  }

  /**
   * The property's uploaded documents. document-service tells us about them through an event, so one that was uploaded a
   * moment ago gets a few seconds to arrive before we say that it is not there.
   */
  private Set<String> uploaded(String propertyId, List<String> asked) {
    long until = System.currentTimeMillis() + waitMs;
    while (true) {
      Set<String> known = asked.isEmpty() ? Set.of() : documents.findByPropertyId(propertyId).stream().map(DocumentView::getId).collect(Collectors.toSet());
      if (known.containsAll(asked) || System.currentTimeMillis() >= until) return known;
      try {
        Thread.sleep(300);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return known;
      }
    }
  }

  private static void refuse(String code, String title, String field, List<String> problems) {
    if (problems.isEmpty()) return;
    throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, code, title, String.join(" ", problems),
        problems.stream().map(m -> new ApiProblem.FieldError(field, "invalid", m)).toList());
  }

  /** A day that exists: the 30th of February is a wrong form, not a record. */
  private static LocalDate day(String date) {
    try {
      return LocalDate.parse(date);
    } catch (DateTimeParseException e) {
      throw new ApiProblem(HttpStatus.BAD_REQUEST, "validation", "Request is not valid", "One or more fields are invalid.",
          List.of(new ApiProblem.FieldError("date", "invalid", "Not a valid date.")));
    }
  }

  private static String who(Actor actor) {
    return actor.name().isEmpty() ? actor.id() : actor.name();
  }

  private static String newId(String prefix) {
    return prefix + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
  }

  static String hash(String token) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
