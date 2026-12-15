package com.pi.property.readmodel;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeps job_view up to date from inspection-service's job events. Every job event carries the job's current
 * customer-visible state, and events for one job share a partition key, so the latest event wins and replays are harmless.
 */
@Component
public class InspectionEventsListener {
  private static final Logger log = LoggerFactory.getLogger(InspectionEventsListener.class);
  private final JobViewRepository jobs;
  private final WorkspaceRepository workspaces;
  private final ObjectMapper mapper;

  public InspectionEventsListener(JobViewRepository jobs, WorkspaceRepository workspaces, ObjectMapper mapper) {
    this.jobs = jobs;
    this.workspaces = workspaces;
    this.mapper = mapper;
  }

  @KafkaListener(topics = "${app.kafka.inspection-topic:inspection.events}", groupId = "property-service",
      autoStartup = "${app.kafka.enabled:false}")
  public void onMessage(String message) throws Exception {
    apply(mapper.readTree(message));
  }

  /** Applies one event envelope (SSOT 101). Events without a job state (other aggregates) are ignored. */
  @Transactional
  public void apply(JsonNode envelope) {
    JsonNode p = envelope.path("payload");
    if ("ReportPublished".equals(envelope.path("eventType").asText())) {
      publish(p);
      return;
    }
    if (!p.hasNonNull("jobId") || !p.hasNonNull("propertyId") || !p.hasNonNull("status") || !p.hasNonNull("requestedAt")) {
      log.debug("Ignoring {} without a job state", envelope.path("eventType").asText());
      return;
    }
    String jobId = p.get("jobId").asText();
    JobView view = jobs.findById(jobId).orElseGet(() -> new JobView(jobId));
    view.update(p.get("propertyId").asText(), p.path("product").asText(""), p.path("priceInr").asInt(0), p.get("status").asText(),
        p.path("payment").asText("PENDING"), OffsetDateTime.parse(p.get("requestedAt").asText()),
        p.hasNonNull("scheduledAt") ? OffsetDateTime.parse(p.get("scheduledAt").asText()) : null, OffsetDateTime.now());
    view.price(p.hasNonNull("listPriceInr") ? p.get("listPriceInr").asInt() : null, p.path("discountInr").asInt(0),
        p.hasNonNull("offer") ? p.get("offer").asText() : null);
    jobs.save(view);
  }

  /** The delivered report becomes the property's workspace. The public sample is never replaced. */
  private void publish(JsonNode p) {
    String propertyId = p.path("propertyId").asText();
    JsonNode workspace = p.path("workspace");
    if (propertyId.isEmpty() || !workspace.isObject() || workspace.path("isSample").asBoolean(false)) return;
    String body = workspace.toString();
    Workspace existing = workspaces.findById(propertyId).orElse(null);
    if (existing != null && existing.isSample()) return;
    if (existing == null) workspaces.save(new Workspace(propertyId, body, false, OffsetDateTime.now()));
    else {
      existing.publish(body, OffsetDateTime.now());
      workspaces.save(existing);
    }
  }
}
