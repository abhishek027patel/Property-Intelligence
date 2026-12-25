package com.pi.property.api;

import com.pi.property.security.Actor;
import java.util.ArrayList;
import java.util.Comparator;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.JsonNode;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyIds;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.outbox.OutboxEvent;
import com.pi.property.outbox.OutboxRepository;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import com.pi.property.domain.DocumentRules;
import com.pi.property.readmodel.DocumentView;
import com.pi.property.readmodel.DocumentViewRepository;
import com.pi.property.readmodel.JobView;
import com.pi.property.readmodel.JobViewRepository;
import com.pi.property.readmodel.Workspace;
import com.pi.property.readmodel.WorkspaceRepository;
import java.time.OffsetDateTime;
import java.time.Year;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PropertyService {
  private final PropertyRepository properties;
  private final OutboxRepository outbox;
  private final WorkspaceRepository workspaces;
  private final JobViewRepository jobs;
  private final DocumentViewRepository documents;
  private final ObjectMapper mapper;
  /** Online payment links exist (PAYMENT_PROVIDER=razorpay); otherwise operations record payments. */
  private final boolean onlinePayments;
  private com.pi.property.readmodel.FeatureViewRepository features;

  /** The online payment switch; set by Spring, absent in older unit tests (then on). */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  public void setFeatures(com.pi.property.readmodel.FeatureViewRepository features) {
    this.features = features;
  }

  private boolean payOnline() {
    return onlinePayments && (features == null || features.isOn("onlinePayments"));
  }

  public PropertyService(PropertyRepository properties, OutboxRepository outbox, WorkspaceRepository workspaces, JobViewRepository jobs,
      DocumentViewRepository documents, ObjectMapper mapper, @Value("${app.payments.provider:}") String paymentProvider) {
    this.documents = documents;
    this.properties = properties;
    this.outbox = outbox;
    this.workspaces = workspaces;
    this.jobs = jobs;
    this.mapper = mapper;
    this.onlinePayments = !paymentProvider.isBlank();
  }

  /** Creates the property and its PropertyCreated event in one transaction. */
  @Transactional
  public Property create(IntakeRequest req, Actor actor) {
    // Several buyers often look at the same home. Each gets their own record and report (decided 24 Dec 2026) and never
    // learns of the other; staff see the likeness as a possible duplicate. Only one's own second entry is refused.
    boolean customer = actor.is("customer");
    properties.findBySourceIgnoreCaseAndMergedIntoIsNullOrderByIdAsc(req.source().trim()).stream()
        .filter(p -> !customer || p.getCreatedBy().equals(actor.id())).findFirst().ifPresent(existing -> {
          throw new ApiProblem(HttpStatus.CONFLICT, "possible-duplicate", "This property is already there", customer
              ? "You already added this property (" + existing.getId() + "). You will find it under your properties."
              : "A property with the same source exists: " + existing.getId() + ".");
        });
    String id;
    do {
      id = PropertyIds.next(req.city(), Year.now());
    } while (properties.existsById(id));
    String type = "Plot / land".equals(req.propertyType()) ? "Plot" : req.propertyType();
    String title = req.bedrooms() == null || req.bedrooms().isBlank() ? type : req.bedrooms().trim() + " BHK " + type;
    Property property = new Property(id, title, type, req.city() == null ? "Location to confirm" : req.city().trim(), req.source().trim(),
        req.sourceMode(), req.intent(), req.bedrooms(), req.area(), actor.id(), OffsetDateTime.now(), req.consent().acceptedAt());
    if (!actor.name().isBlank()) property.setCreatedByName(actor.name());
    properties.save(property);
    outbox.save(new OutboxEvent("PropertyCreated", id, json(createdPayload(property))));
    return property;
  }

  /**
   * PropertyCreated carries what other services keep a copy of: inspection-service needs the owner (bookings are owner
   * only), title, location and the address the inspector visits. Not the intake answers or consent time.
   */
  static Map<String, Object> createdPayload(Property p) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("propertyId", p.getId());
    payload.put("title", p.getTitle());
    payload.put("location", p.getLocation());
    payload.put("type", p.getType());
    payload.put("intent", p.getIntent());
    payload.put("createdBy", p.getCreatedBy());
    // Same wording as the monolith's inspector job (upsertInspectionJob): an address, or the city and the listing.
    payload.put("address", "address".equals(p.getSourceMode()) ? p.getSource() : p.getLocation() + " — listing: " + p.getSource());
    return payload;
  }

  public Optional<Property> find(String id) {
    return properties.findById(id);
  }

  /**
   * The workspace as the customer sees it. Documents keep moving after delivery (uploads, professional review), so their
   * current state replaces what was published, as in the monolith. The sample stays as it is.
   */
  public String workspaceBody(Workspace w) {
    if (w.isSample()) return w.getBody();
    try {
      ObjectNode body = (ObjectNode) mapper.readTree(w.getBody());
      List<DocumentView> docs = documents.findByPropertyIdOrderByUpdatedAtAsc(w.getPropertyId());
      ArrayNode list = mapper.createArrayNode();
      for (DocumentView d : docs) if (d.getCustomerView() != null) list.add(mapper.readTree(d.getCustomerView()));
      ArrayNode missing = mapper.createArrayNode();
      DocumentRules.missing(docs.stream().map(d -> new DocumentRules.Doc(d.getType(), d.getStatus(), true)).toList())
          .forEach(e -> missing.addObject().put("type", e.type()).put("why", e.why()));
      if (body.path("report").isObject()) ((ObjectNode) body.get("report")).put("documentCount", docs.size());
      ObjectNode records = body.path("records").isObject() ? (ObjectNode) body.get("records") : body.putObject("records");
      records.set("documents", list);
      records.set("missingDocuments", missing);
      // In order of time, as in the monolith (mergePassport).
      if (records.path("passport").isArray()) {
        List<JsonNode> events = new ArrayList<>();
        records.get("passport").forEach(events::add);
        events.sort(Comparator.comparing((JsonNode e) -> e.path("date").asString()).thenComparing(e -> e.path("id").asString()));
        records.set("passport", mapper.createArrayNode().addAll(events));
      }
      return mapper.writeValueAsString(body);
    } catch (JacksonException e) {
      throw new IllegalStateException("Stored workspace is not valid JSON", e);
    }
  }

  public Optional<Workspace> workspace(String propertyId) {
    return workspaces.findById(propertyId);
  }

  public CustomerViews.PropertyDetail detail(Property p) {
    List<CustomerViews.CustomerJob> mine = jobs.findByPropertyIdOrderByRequestedAtDesc(p.getId()).stream()
        .map(j -> CustomerViews.CustomerJob.from(j, payOnline())).toList();
    return CustomerViews.PropertyDetail.from(p, workspaces.existsById(p.getId()), mine);
  }

  /** The customer's own properties, newest first, each with its jobs and whether a report has been delivered. */
  public List<CustomerViews.MyProperty> mine(String customerId) {
    List<Property> own = properties.findByCreatedByAndMergedIntoIsNullOrderByCreatedAtDesc(customerId);
    List<String> ids = own.stream().map(Property::getId).toList();
    Map<String, List<JobView>> byProperty = jobs.findByPropertyIdInOrderByRequestedAtDesc(ids).stream()
        .collect(Collectors.groupingBy(JobView::getPropertyId));
    var delivered = workspaces.findAllById(ids).stream().map(Workspace::getPropertyId).collect(Collectors.toSet());
    Map<String, List<DocumentView>> papers = documents.findByPropertyIdIn(ids).stream().collect(Collectors.groupingBy(DocumentView::getPropertyId));
    boolean online = payOnline();
    return own.stream().map(p -> new CustomerViews.MyProperty(p.getId(), p.getTitle(), p.getLocation(), p.getType(), p.getCreatedAt(),
        delivered.contains(p.getId()),
        DocumentRules.missing(papers.getOrDefault(p.getId(), List.of()).stream().map(d -> new DocumentRules.Doc(d.getType(), d.getStatus(), true)).toList()),
        byProperty.getOrDefault(p.getId(), List.of()).stream().map(j -> CustomerViews.CustomerJob.from(j, online)).toList()))
        .toList();
  }

  private String json(Map<String, Object> payload) {
    try {
      return mapper.writeValueAsString(payload);
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }
}
