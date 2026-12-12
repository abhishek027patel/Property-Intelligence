package com.pi.property.api;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyIds;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.outbox.OutboxEvent;
import com.pi.property.outbox.OutboxRepository;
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
  private final ObjectMapper mapper;
  /** Online payment links exist (PAYMENT_PROVIDER=razorpay); otherwise operations record payments. */
  private final boolean onlinePayments;

  public PropertyService(PropertyRepository properties, OutboxRepository outbox, WorkspaceRepository workspaces, JobViewRepository jobs,
      ObjectMapper mapper, @Value("${app.payments.provider:}") String paymentProvider) {
    this.properties = properties;
    this.outbox = outbox;
    this.workspaces = workspaces;
    this.jobs = jobs;
    this.mapper = mapper;
    this.onlinePayments = !paymentProvider.isBlank();
  }

  /** Creates the property and its PropertyCreated event in one transaction. */
  @Transactional
  public Property create(IntakeRequest req, String actor, String actorName) {
    properties.findFirstBySourceIgnoreCaseAndMergedIntoIsNull(req.source().trim()).ifPresent(existing -> {
      throw new DuplicatePropertyException(existing.getId());
    });
    String id;
    do {
      id = PropertyIds.next(req.city(), Year.now());
    } while (properties.existsById(id));
    String type = "Plot / land".equals(req.propertyType()) ? "Plot" : req.propertyType();
    String title = req.bedrooms() == null || req.bedrooms().isBlank() ? type : req.bedrooms().trim() + " BHK " + type;
    Property property = new Property(id, title, type, req.city() == null ? "Location to confirm" : req.city().trim(), req.source().trim(),
        req.sourceMode(), req.intent(), req.bedrooms(), req.area(), actor, OffsetDateTime.now(), req.consent().acceptedAt());
    if (actorName != null && !actorName.isBlank()) property.setCreatedByName(actorName.trim());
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

  public Optional<Workspace> workspace(String propertyId) {
    return workspaces.findById(propertyId);
  }

  public CustomerViews.PropertyDetail detail(Property p) {
    List<CustomerViews.CustomerJob> mine = jobs.findByPropertyIdOrderByRequestedAtDesc(p.getId()).stream()
        .map(j -> CustomerViews.CustomerJob.from(j, onlinePayments)).toList();
    return CustomerViews.PropertyDetail.from(p, workspaces.existsById(p.getId()), mine);
  }

  /** The customer's own properties, newest first, each with its jobs and whether a report has been delivered. */
  public List<CustomerViews.MyProperty> mine(String customerId) {
    List<Property> own = properties.findByCreatedByAndMergedIntoIsNullOrderByCreatedAtDesc(customerId);
    List<String> ids = own.stream().map(Property::getId).toList();
    Map<String, List<JobView>> byProperty = jobs.findByPropertyIdInOrderByRequestedAtDesc(ids).stream()
        .collect(Collectors.groupingBy(JobView::getPropertyId));
    var delivered = workspaces.findAllById(ids).stream().map(Workspace::getPropertyId).collect(Collectors.toSet());
    return own.stream().map(p -> new CustomerViews.MyProperty(p.getId(), p.getTitle(), p.getLocation(), p.getType(), p.getCreatedAt(),
        delivered.contains(p.getId()),
        byProperty.getOrDefault(p.getId(), List.of()).stream().map(j -> CustomerViews.CustomerJob.from(j, onlinePayments)).toList()))
        .toList();
  }

  private String json(Map<String, Object> payload) {
    try {
      return mapper.writeValueAsString(payload);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  public static class DuplicatePropertyException extends RuntimeException {
    private final String existingId;

    public DuplicatePropertyException(String existingId) {
      super("A property with the same source exists: " + existingId);
      this.existingId = existingId;
    }

    public String existingId() { return existingId; }
  }
}
