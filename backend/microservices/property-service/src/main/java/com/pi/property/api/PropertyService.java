package com.pi.property.api;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyIds;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.outbox.OutboxEvent;
import com.pi.property.outbox.OutboxRepository;
import java.time.OffsetDateTime;
import java.time.Year;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PropertyService {
  private final PropertyRepository properties;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public PropertyService(PropertyRepository properties, OutboxRepository outbox, ObjectMapper mapper) {
    this.properties = properties;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  /** Creates the property and its PropertyCreated event in one transaction. */
  @Transactional
  public Property create(IntakeRequest req, String actor) {
    properties.findFirstBySourceIgnoreCase(req.source().trim()).ifPresent(existing -> {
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
    properties.save(property);
    outbox.save(new OutboxEvent("PropertyCreated", id, json(Map.of("propertyId", id, "type", type, "intent", req.intent()))));
    return property;
  }

  public Optional<Property> find(String id) {
    return properties.findById(id);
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
