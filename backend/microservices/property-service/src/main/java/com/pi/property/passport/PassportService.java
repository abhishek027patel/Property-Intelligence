package com.pi.property.passport;

import com.pi.property.audit.AuditDetail;
import com.pi.property.outbox.OutboxEvent;
import com.pi.property.outbox.OutboxRepository;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** What is kept for the Passport. A change and its event are one transaction; events carry ids, never names or texts. */
@Service
public class PassportService {
  private final EntryRepository entries;
  private final ShareRepository shares;
  private final CorrectionRepository corrections;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public PassportService(EntryRepository entries, ShareRepository shares, CorrectionRepository corrections, OutboxRepository outbox, ObjectMapper mapper) {
    this.entries = entries;
    this.shares = shares;
    this.corrections = corrections;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  /** The published Passport with the owner's active entries, oldest first, and accepted corrections beside their record. */
  public ArrayNode current(String propertyId, JsonNode published) {
    List<JsonNode> events = new ArrayList<>();
    published.forEach(e -> events.add(e.deepCopy()));
    entries.findByPropertyIdAndStatus(propertyId, "ACTIVE").forEach(e -> events.add(event(e.body())));
    events.sort(Comparator.comparing((JsonNode e) -> e.path("date").asString()).thenComparing(e -> e.path("id").asString()));
    corrections.findByPropertyIdAndStatus(propertyId, "ACCEPTED").stream().map(CorrectionRow::body).sorted(Comparator.comparing(Correction::decidedAt))
        .forEach(c -> events.stream().filter(e -> e.path("id").asString().equals(c.eventId())).forEach(e -> {
          ArrayNode mine = e.path("corrections").isArray() ? (ArrayNode) e.get("corrections") : ((ObjectNode) e).putArray("corrections");
          mine.addObject().put("acceptedAt", c.decidedAt()).put("text", c.staffNote());
        }));
    return mapper.createArrayNode().addAll(events);
  }

  private ObjectNode event(Entry e) {
    ObjectNode n = mapper.createObjectNode();
    n.put("id", e.id()).put("date", e.date()).put("title", e.title()).put("kind", e.kind()).put("verification", e.verification());
    n.put("provider", e.provider()).put("actualCost", e.actualCost());
    e.documentIds().forEach(n.putArray("documents")::add);
    return n.put("evidenceCount", 0).put("warranty", e.warranty()).put("ownerEntry", true);
  }

  @Transactional
  public Entry save(EntryRow row, Entry next, String event, Map<String, Object> payload) {
    row.set(next);
    outbox.save(new OutboxEvent(event, next.id(), mapper.writeValueAsString(payload)));
    return entries.save(row).body();
  }

  /**
   * Work by a vendor that the customer confirmed (VendorWorkConfirmed): the owner's report, with the vendor named. Nobody of
   * ours checked it, so it never starts as verified. The event may come twice.
   */
  @Transactional
  public void addVendorWork(JsonNode p, String propertyId) {
    String id = p.path("entryId").asString();
    if (entries.existsById(id)) return;
    Entry entry = new Entry(id, propertyId, p.path("ownerId").asString(), p.path("createdAt").asString(), p.path("date").asString(), p.path("kind").asString(),
        p.path("title").asString(), p.path("provider").asString(), p.hasNonNull("actualCost") ? p.get("actualCost").decimalValue() : null,
        p.hasNonNull("warranty") ? p.get("warranty").asString() : null, List.of(), "OWNER_REPORTED", null, null, null, "ACTIVE");
    save(new EntryRow(entry), entry, "PassportEntryAdded", Map.of("propertyId", propertyId, "kind", entry.kind(), "source", "vendor-project"));
  }

  /** An invoice paid after the work was confirmed. What staff verified is theirs to change. */
  @Transactional
  public void vendorWorkPaid(JsonNode p) {
    entries.findById(p.path("entryId").asString()).filter(r -> r.body().status().equals("ACTIVE") && r.body().verification().equals("OWNER_REPORTED")).ifPresent(r -> {
      r.set(r.body().costing(p.hasNonNull("actualCost") ? p.get("actualCost").decimalValue() : null));
      entries.save(r);
    });
  }

  @Transactional
  public Share save(ShareRow row, Share next, String event, Map<String, Object> payload) {
    row.set(next);
    outbox.save(new OutboxEvent(event, next.id(), mapper.writeValueAsString(payload)));
    return shares.save(row).body();
  }

  @Transactional
  public Correction save(CorrectionRow row, Correction next, String event, Map<String, Object> payload) {
    row.set(next);
    outbox.save(new OutboxEvent(event, next.id(), mapper.writeValueAsString(payload)));
    return corrections.save(row).body();
  }

  /** Staff merged two records of the same home: everything goes to the one that is kept. */
  @Transactional
  public Map<String, Integer> move(String from, String into) {
    List<EntryRow> e = entries.findByPropertyId(from);
    List<ShareRow> s = shares.findByPropertyId(from);
    List<CorrectionRow> c = corrections.findByPropertyId(from);
    e.forEach(r -> r.set(r.body().movedTo(into)));
    s.forEach(r -> r.set(r.body().movedTo(into)));
    c.forEach(r -> r.set(r.body().movedTo(into)));
    entries.saveAll(e);
    shares.saveAll(s);
    corrections.saveAll(c);
    return Map.of("passportEntries", e.size(), "passportLinks", s.size(), "passportCorrections", c.size());
  }

  /** The Passport's part of a customer's data export. Which member of staff checked an entry stays out. */
  public Map<String, Object> export(String customerId) {
    String now = Times.now();
    return AuditDetail.fields(
        "passportEntries", entries.findByOwnerIdOrderByIdAsc(customerId).stream().map(EntryRow::body).filter(e -> !e.status().equals("ERASED"))
            .map(e -> ((ObjectNode) mapper.valueToTree(e)).without(List.of("verifiedBy", "verificationNote"))).toList(),
        "passportLinks", shares.findByOwnerIdOrderByIdAsc(customerId).stream().map(ShareRow::body).filter(s -> s.status().equals("LIVE")).map(s -> s.view(now)).toList(),
        "passportCorrections", corrections.findByOwnerIdOrderByIdAsc(customerId).stream().map(CorrectionRow::body).toList());
  }

  /** Account deletion. Safe to run again: nothing is linked to the customer any more. */
  @Transactional
  public void erase(String customerId, String pseudonym) {
    List<EntryRow> e = entries.findByOwnerIdOrderByIdAsc(customerId);
    List<ShareRow> s = shares.findByOwnerIdOrderByIdAsc(customerId);
    List<CorrectionRow> c = corrections.findByOwnerIdOrderByIdAsc(customerId);
    String now = Times.now();
    e.forEach(r -> r.set(r.body().erased(pseudonym)));
    s.forEach(r -> r.set(r.body().erased(pseudonym, now)));
    c.forEach(r -> r.set(r.body().erased(pseudonym)));
    entries.saveAll(e);
    shares.saveAll(s);
    corrections.saveAll(c);
  }
}
