package com.pi.inspection.api;

import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.InspectorProfileRepository;
import com.pi.inspection.security.InternalToken;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * For notification-service, when a message goes out: whom it is about and how to reach them, as it is now. After an account
 * was deleted there is no address left, so nothing is sent. The ids are in the body, never in an address.
 */
@RestController
public class MessageSourceController {
  private final InspectionJobRepository jobs;
  private final InspectorProfileRepository inspectors;
  private final InternalToken token;

  public MessageSourceController(InspectionJobRepository jobs, InspectorProfileRepository inspectors, InternalToken token) {
    this.jobs = jobs;
    this.inspectors = inspectors;
    this.token = token;
  }

  public record About(String id) {}

  @PostMapping("/internal/messages/job")
  public Map<String, Object> job(@RequestBody About about, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    InspectionJob job = jobs.findById(about.id()).orElseThrow(MessageSourceController::missing);
    Map<String, Object> facts = new LinkedHashMap<>();
    facts.put("id", job.getId());
    facts.put("propertyId", job.getPropertyId());
    facts.put("propertyTitle", job.getPropertyTitle());
    facts.put("city", job.getCity());
    facts.put("customerId", job.getCustomerId());
    facts.put("customerName", job.getCustomerName());
    facts.put("customerEmail", job.getCustomerEmail());
    facts.put("customerPhone", job.getCustomerPhone());
    facts.put("whatsappOptIn", job.isWhatsappOptIn());
    facts.put("status", job.getStatus());
    facts.put("scheduledAt", job.getScheduledAt());
    facts.put("inspectorId", job.getInspectorId());
    return facts;
  }

  /** The inspector's sign-in, for their phones. */
  @PostMapping("/internal/messages/inspector")
  public Map<String, Object> inspector(@RequestBody About about, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    Map<String, Object> facts = new LinkedHashMap<>();
    facts.put("userId", inspectors.findById(about.id()).orElseThrow(MessageSourceController::missing).getUserId());
    return facts;
  }

  /** The name and e-mail a customer gave with their latest booking that has one. */
  @PostMapping("/internal/messages/customer")
  public Map<String, Object> customer(@RequestBody About about, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    List<InspectionJob> latest = jobs.findByCustomerIdOrderByRequestedAtAsc(about.id()).reversed();
    InspectionJob job = latest.stream().filter(j -> j.getCustomerEmail() != null && !j.getCustomerEmail().isBlank()).findFirst().orElseThrow(MessageSourceController::missing);
    return Map.of("name", job.getCustomerName(), "email", job.getCustomerEmail());
  }

  private static ResponseStatusException missing() {
    return new ResponseStatusException(HttpStatus.NOT_FOUND);
  }
}
