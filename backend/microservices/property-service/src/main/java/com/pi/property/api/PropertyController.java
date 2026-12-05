package com.pi.property.api;

import com.pi.property.domain.Property;
import jakarta.validation.Valid;
import java.net.URI;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@RestController
public class PropertyController {
  private final PropertyService service;

  public PropertyController(PropertyService service) {
    this.service = service;
  }

  /** Actor comes from the gateway (X-Actor-Id) until real authentication exists. */
  @PostMapping("/v1/properties")
  public ResponseEntity<PropertyResponse> create(@Valid @RequestBody IntakeRequest request,
      @RequestHeader(value = "X-Actor-Id", defaultValue = "anonymous") String actor) {
    Property property = service.create(request, actor);
    return ResponseEntity.created(URI.create("/v1/properties/" + property.getId())).body(PropertyResponse.from(property));
  }

  @GetMapping("/v1/properties/{id}")
  public PropertyResponse get(@PathVariable String id) {
    return service.find(id).map(PropertyResponse::from)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Property " + id + " was not found."));
  }
}
