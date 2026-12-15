package com.pi.property.api;

import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.security.InternalToken;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/** This service's part of the management analytics (document-service, SSOT 107): when properties were added. */
@RestController
public class AnalyticsPartController {
  /** The one UTC form the analytics rules compare as text (JavaScript's toISOString). */
  static final DateTimeFormatter ISO_UTC = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

  private final PropertyRepository properties;
  private final InternalToken token;

  public AnalyticsPartController(PropertyRepository properties, InternalToken token) {
    this.properties = properties;
    this.token = token;
  }

  /** Merged duplicates are left out, as in the monolith. No personal data: times only. */
  @GetMapping("/internal/analytics")
  public Map<String, Object> part(@RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    return Map.of("propertiesCreatedAt", properties.findAll().stream().filter(p -> p.getMergedInto() == null)
        .map(Property::getCreatedAt).map(ISO_UTC::format).toList());
  }
}
