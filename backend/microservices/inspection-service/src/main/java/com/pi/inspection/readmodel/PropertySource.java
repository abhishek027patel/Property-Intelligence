package com.pi.inspection.readmodel;

import com.pi.inspection.payments.CircuitBreaker;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The property a customer books for: our copy, or, in the moment before its event has arrived, property-service's answer.
 * People book right after they add their home, sometimes faster than the event. Without an answer it is "not found", as before.
 */
@Component
public class PropertySource {
  private static final Logger log = LoggerFactory.getLogger(PropertySource.class);
  private final PropertyViewRepository copies;
  private final URI address;
  private final String token;
  private final ObjectMapper mapper;
  private final CircuitBreaker breaker = new CircuitBreaker();
  private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(2)).build();

  public PropertySource(PropertyViewRepository copies, @Value("${PROPERTY_SERVICE_URL:}") String url, @Value("${INTERNAL_TOKEN:}") String token, ObjectMapper mapper) {
    this.copies = copies;
    this.address = url.isBlank() || token.isBlank() ? null : URI.create(url.replaceAll("/+$", "") + "/internal/property-copies");
    this.token = token;
    this.mapper = mapper;
  }

  /** Not saved: the event does that, so there is one writer. */
  public Optional<PropertyView> find(String id) {
    Optional<PropertyView> copy = copies.findById(id);
    return copy.isPresent() || address == null ? copy : ask(id);
  }

  private Optional<PropertyView> ask(String id) {
    Long ticket = breaker.enter();
    if (ticket == null) return Optional.empty();
    boolean failed = true;
    try {
      HttpResponse<String> res = http.send(HttpRequest.newBuilder(address).timeout(Duration.ofSeconds(3)).header("content-type", "application/json").header("X-Internal-Token", token)
          .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(Map.of("id", id)))).build(), HttpResponse.BodyHandlers.ofString());
      failed = res.statusCode() >= 500;
      if (res.statusCode() != 200) return Optional.empty();
      JsonNode p = mapper.readTree(res.body());
      return Optional.of(new PropertyView(p.path("propertyId").asString(), p.path("title").asString(), p.path("location").asString(), p.path("address").asString(), p.path("type").asString(),
          p.path("createdBy").asString()));
    } catch (IOException | JacksonException e) {
      log.warn("property-service did not say whether a new property exists: {}", e.getClass().getSimpleName());
      return Optional.empty();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return Optional.empty();
    } finally {
      breaker.done(ticket, failed);
    }
  }
}
