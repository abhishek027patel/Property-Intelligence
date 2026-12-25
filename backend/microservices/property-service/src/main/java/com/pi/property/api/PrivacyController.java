package com.pi.property.api;

import com.pi.property.decision.DecisionService;
import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.passport.PassportService;
import com.pi.property.security.InternalToken;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * This service's part of a customer's data export and account deletion (SSOT 57, 59), called by document-service
 * (privacy). Properties stay after deletion — they describe the building — but lose the link to the customer. What the owner
 * wrote in the Passport and their purchase figures are erased, and the links they shared stop working.
 */
@RestController
public class PrivacyController {
  private final PropertyRepository properties;
  private final PassportService passport;
  private final DecisionService decisions;
  private final InternalToken token;

  public PrivacyController(PropertyRepository properties, PassportService passport, DecisionService decisions, InternalToken token) {
    this.decisions = decisions;
    this.passport = passport;
    this.properties = properties;
    this.token = token;
  }

  public record EraseRequest(@NotBlank @Pattern(regexp = "^DEL-[A-Z0-9]{8}$") String requestId) {}

  @GetMapping("/internal/privacy/customers/{customerId}")
  public Map<String, Object> export(@PathVariable String customerId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    List<Property> mine = properties.findByCreatedByOrderByCreatedAtAsc(customerId);
    Map<String, Object> parts = new LinkedHashMap<>(passport.export(customerId));
    parts.put("purchaseFigures", decisions.export(customerId));
    parts.put("properties", mine);
    parts.put("propertyIds", mine.stream().map(Property::getId).toList());
    return parts;
  }

  /** Idempotent: a second call finds nothing linked to the customer any more. */
  @PostMapping("/internal/privacy/customers/{customerId}/erase")
  @Transactional
  public Map<String, Object> erase(@PathVariable String customerId, @Valid @RequestBody EraseRequest body,
      @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    List<Property> mine = properties.findByCreatedByOrderByCreatedAtAsc(customerId);
    passport.erase(customerId, "deleted:" + body.requestId());
    decisions.erase(customerId, "deleted:" + body.requestId());
    mine.forEach(p -> p.unlinkCustomer("deleted:" + body.requestId()));
    properties.saveAll(mine);
    return Map.of("propertiesUnlinked", mine.size());
  }
}
