package com.pi.property.api;

import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.readmodel.Workspace;
import com.pi.property.readmodel.WorkspaceRepository;
import com.pi.property.security.InternalToken;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * What the Design Studio (design-service, ADR-006) may ask: which properties a customer has, and the findings of a delivered
 * report. It checks that the property is the customer's own and that they agreed, and keeps no copy.
 */
@RestController
public class DesignSourceController {
  private final PropertyRepository properties;
  private final WorkspaceRepository workspaces;
  private final InternalToken token;
  private final ObjectMapper mapper;

  public DesignSourceController(PropertyRepository properties, WorkspaceRepository workspaces, InternalToken token, ObjectMapper mapper) {
    this.properties = properties;
    this.workspaces = workspaces;
    this.token = token;
    this.mapper = mapper;
  }

  /** No address: the city and the kind of home are enough. */
  public record DesignProperty(String id, String type, String location, String createdBy, String mergedInto) {
    static DesignProperty of(Property p) {
      return new DesignProperty(p.getId(), p.getType(), p.getLocation(), p.getCreatedBy(), p.getMergedInto());
    }
  }

  public record Report(String title, String location, JsonNode findings) {}

  @GetMapping("/internal/customers/{customerId}/properties")
  public Map<String, List<DesignProperty>> mine(@PathVariable String customerId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    return Map.of("properties", properties.findByCreatedByOrderByCreatedAtAsc(customerId).stream().sorted(Comparator.comparing(Property::getId)).map(DesignProperty::of).toList());
  }

  @GetMapping("/internal/properties/{propertyId}")
  public ResponseEntity<DesignProperty> property(@PathVariable String propertyId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    return ResponseEntity.of(properties.findById(propertyId).map(DesignProperty::of));
  }

  public record About(String id) {}

  /** The same as PropertyCreated says, for a service that is asked about a new property before that event reached it. */
  @PostMapping("/internal/property-copies")
  public ResponseEntity<Map<String, Object>> copy(@RequestBody About about, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    return ResponseEntity.of(properties.findById(about.id()).filter(p -> p.getMergedInto() == null).map(PropertyService::createdPayload));
  }

  @GetMapping("/internal/properties/{propertyId}/report")
  public ResponseEntity<Report> report(@PathVariable String propertyId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    return ResponseEntity.of(workspaces.findById(propertyId).filter(w -> !w.isSample()).map(Workspace::getBody).map(mapper::readTree)
        .map(w -> new Report(w.path("property").path("title").asString(), w.path("property").path("location").asString(), w.path("report").path("findings"))));
  }
}
