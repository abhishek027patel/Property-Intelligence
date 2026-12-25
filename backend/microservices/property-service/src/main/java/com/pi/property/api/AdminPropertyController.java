package com.pi.property.api;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.pi.property.audit.AuditDetail;
import com.pi.property.decision.DecisionService;
import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyRecords;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.outbox.OutboxEvent;
import com.pi.property.outbox.OutboxRepository;
import com.pi.property.passport.PassportService;
import com.pi.property.readmodel.CaseView;
import com.pi.property.readmodel.CaseViewRepository;
import com.pi.property.readmodel.DocumentView;
import com.pi.property.readmodel.DocumentViewRepository;
import com.pi.property.readmodel.JobView;
import com.pi.property.readmodel.JobViewRepository;
import com.pi.property.readmodel.PartnerView;
import com.pi.property.readmodel.PartnerViewRepository;
import com.pi.property.readmodel.WorkspaceRepository;
import com.pi.property.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Customers and properties for staff (SSOT 140.4): search, one property's full record, duplicates and merge. */
@RestController
public class AdminPropertyController {
  private final PropertyRepository properties;
  private final JobViewRepository jobs;
  private final DocumentViewRepository documents;
  private final CaseViewRepository cases;
  private final WorkspaceRepository workspaces;
  private final PartnerViewRepository partners;
  private final OutboxRepository outbox;
  private final PassportService passport;
  private final DecisionService decisions;
  private final ObjectMapper mapper;

  public AdminPropertyController(PropertyRepository properties, JobViewRepository jobs, DocumentViewRepository documents, CaseViewRepository cases,
      WorkspaceRepository workspaces, PartnerViewRepository partners, OutboxRepository outbox, PassportService passport, DecisionService decisions, ObjectMapper mapper) {
    this.decisions = decisions;
    this.partners = partners;
    this.passport = passport;
    this.properties = properties;
    this.jobs = jobs;
    this.documents = documents;
    this.cases = cases;
    this.workspaces = workspaces;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  public record ListItem(String id, String title, String location, String source, String createdBy, String createdAt, String mergedInto,
      String customerName, long jobs, int possibleDuplicates) {}

  public record JobRow(String id, String product, String status, String payment, OffsetDateTime requestedAt) {}

  public record DocumentRow(String id, String type, String status, String reviewer) {}

  public record CaseRow(String id, String subject, String kind, String status) {}

  public record Duplicate(String id, double score, PropertyRecords.View property) {}

  public record Detail(Property property, String customerName, boolean reportPublished, List<JobRow> jobs, List<DocumentRow> documents,
      List<CaseRow> cases, List<Duplicate> duplicates) {}

  public record MergeRequest(@NotBlank @Size(max = 40) String into) {}

  /** {@code moved}: how many of each kind came along. Kinds that no service keeps yet (microservices-plan.md) are 0. */
  public record MergeResult(String merged, String into, int jobsMoved, Map<String, Integer> moved) {}

  @GetMapping("/v1/admin/properties")
  public List<ListItem> list(@RequestParam(required = false) String q, HttpServletRequest request) {
    Actor.from(request).require("customers.view");
    List<Property> stored = properties.findAllByOrderByCreatedAtDesc();
    List<PropertyRecords.View> all = stored.stream().map(PropertyRecords.View::of).toList();
    Map<String, String> names = names(stored);
    // The same customer's, which staff can merge. Likenesses with other customers' records are on the property's page.
    Map<String, List<PropertyRecords.View>> sameOwner = all.stream().collect(Collectors.groupingBy(PropertyRecords.View::createdBy));
    String query = q == null ? "" : q.substring(0, Math.min(q.length(), 120));
    return PropertyRecords.search(all, query, names).stream().limit(200).map(p -> new ListItem(p.id(), p.title(), p.location(), p.source(),
        p.createdBy(), p.createdAt(), p.mergedInto(), names.get(p.createdBy()), jobs.countByPropertyId(p.id()),
        p.mergedInto() != null ? 0 : PropertyRecords.duplicateCandidates(p, sameOwner.get(p.createdBy())).size())).toList();
  }

  @GetMapping("/v1/admin/properties/{id}")
  public Detail get(@PathVariable String id, HttpServletRequest request) {
    Actor.from(request).require("customers.view");
    Property property = find(id);
    List<Property> stored = properties.findAllByOrderByCreatedAtDesc();
    List<PropertyRecords.View> all = stored.stream().map(PropertyRecords.View::of).toList();
    List<Duplicate> duplicates = PropertyRecords.duplicateCandidates(PropertyRecords.View.of(property), all).stream().limit(20)
        .map(c -> new Duplicate(c.id(), c.score(), all.stream().filter(v -> v.id().equals(c.id())).findFirst().orElse(null))).toList();
    AuditDetail.describe("Customer's property record opened", "property", id, null, null);
    return new Detail(property, names(stored).get(property.getCreatedBy()), workspaces.existsById(id),
        jobs.findByPropertyIdOrderByRequestedAtDesc(id).stream().map(j -> new JobRow(j.getJobId(), j.getProduct(), j.getStatus(), j.getPayment(), j.getRequestedAt())).toList(),
        documents.findByPropertyId(id).stream().map(d -> new DocumentRow(d.getId(), d.getType(), d.getStatus(), d.getReviewer())).toList(),
        cases.findByPropertyId(id).stream().map(c -> new CaseRow(c.getId(), c.getSubject(), c.getKind(), c.getStatus())).toList(),
        duplicates);
  }

  /**
   * Merge a duplicate into the record to keep: its jobs, documents and cases move (here at once; in their own services
   * through PropertiesMerged), and the duplicate is marked merged.
   */
  @PostMapping("/v1/admin/properties/{id}/merge")
  @Transactional
  public MergeResult merge(@PathVariable String id, @Valid @RequestBody MergeRequest body, HttpServletRequest request) {
    Actor.from(request).require("properties.merge");
    Property from = find(id);
    Property into = properties.findById(body.into()).orElseThrow(() -> ApiProblem.notFound("Property"));
    String problem = PropertyRecords.mergeProblem(PropertyRecords.View.of(from), PropertyRecords.View.of(into));
    if (problem == null && workspaces.existsById(id)) {
      problem = "The duplicate already has a delivered report. Keep that record instead, or merge the other way.";
    }
    if (problem != null) throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "cannot-merge", "Cannot merge these properties", problem);
    List<JobView> moved = jobs.findByPropertyIdOrderByRequestedAtDesc(id);
    moved.forEach(j -> j.moveTo(into.getId()));
    jobs.saveAll(moved);
    List<DocumentView> docs = documents.findByPropertyId(id);
    docs.forEach(d -> d.moveTo(into.getId()));
    documents.saveAll(docs);
    List<CaseView> movedCases = cases.findByPropertyId(id);
    movedCases.forEach(c -> c.moveTo(into.getId()));
    cases.saveAll(movedCases);
    Map<String, Integer> counts = new LinkedHashMap<>();
    counts.put("jobs", moved.size());
    counts.put("cases", movedCases.size());
    counts.put("documents", docs.size());
    counts.putAll(passport.move(id, into.getId()));
    List<PartnerView> partnerRecords = partners.findByPropertyId(id);
    for (String kind : List.of(PartnerView.REQUEST, PartnerView.PROJECT)) {
      counts.put(kind, (int) partnerRecords.stream().filter(r -> r.getKind().equals(kind)).count());
    }
    partnerRecords.forEach(r -> r.moveTo(into.getId()));
    partners.saveAll(partnerRecords);
    counts.put("designs", 0);
    counts.put("purchaseFigures", decisions.move(id, into.getId()));
    from.mergeInto(into.getId());
    properties.save(from);
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("from", id);
    payload.put("into", into.getId());
    payload.put("intoTitle", into.getTitle());
    try {
      outbox.save(new OutboxEvent("PropertiesMerged", id, mapper.writeValueAsString(payload)));
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
    AuditDetail.describe("Property merged into " + into.getId(), "property", id, AuditDetail.fields("mergedInto", null),
        AuditDetail.fields("mergedInto", into.getId(), "moved", counts));
    return new MergeResult(id, into.getId(), moved.size(), counts);
  }

  /** Customer names as given at intake (the monolith takes them from bookings; same Keycloak name). */
  private static Map<String, String> names(List<Property> all) {
    Map<String, String> names = new HashMap<>();
    for (Property p : all) if (p.getCreatedByName() != null) names.putIfAbsent(p.getCreatedBy(), p.getCreatedByName());
    return names;
  }

  private Property find(String id) {
    return properties.findById(id).orElseThrow(() -> ApiProblem.notFound("Property " + id));
  }
}
