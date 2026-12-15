package com.pi.inspection.readmodel;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.JobService;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.InspectionJobRepository;
import java.time.OffsetDateTime;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeps the local copies current from other services' events (backend/contracts/events/README.md). Each event carries
 * the full current state of what is copied, so replays are harmless.
 */
@Component
public class UpstreamEventsListener {
  private final PropertyViewRepository properties;
  private final PolicyViewRepository policies;
  private final ProductViewRepository products;
  private final ConsentViewRepository consents;
  private final EvidenceViewRepository evidence;
  private final InspectionJobRepository jobs;
  private final ObjectMapper mapper;
  private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(UpstreamEventsListener.class);
  /** Set by Spring after construction (JobService also reads the copies this listener keeps). */
  private JobService jobService;

  private PricingViewRepository pricingViews;

  /** The pricing copy (prices per city, offers, cities, switches); set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  public void setPricingViews(PricingViewRepository pricingViews) {
    this.pricingViews = pricingViews;
  }

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setJobService(@org.springframework.context.annotation.Lazy JobService jobService) {
    this.jobService = jobService;
  }

  public UpstreamEventsListener(PropertyViewRepository properties, PolicyViewRepository policies, ProductViewRepository products,
      ConsentViewRepository consents, EvidenceViewRepository evidence, InspectionJobRepository jobs, ObjectMapper mapper) {
    this.evidence = evidence;
    this.jobs = jobs;
    this.properties = properties;
    this.policies = policies;
    this.products = products;
    this.consents = consents;
    this.mapper = mapper;
  }

  @KafkaListener(topics = {"${app.kafka.property-topic:property.events}", "${app.kafka.backoffice-topic:backoffice.events}",
      "${app.kafka.evidence-topic:evidence.events}"},
      groupId = "inspection-service", autoStartup = "${app.kafka.enabled:false}")
  public void onMessage(String message) throws Exception {
    apply(mapper.readTree(message));
  }

  @Transactional
  public void apply(JsonNode envelope) {
    JsonNode p = envelope.path("payload");
    switch (envelope.path("eventType").asText()) {
      case "PropertyCreated" -> properties.save(new PropertyView(p.path("propertyId").asText(), p.path("title").asText(),
          p.path("location").asText(), p.path("address").asText(p.path("location").asText()), p.path("type").asText(), p.path("createdBy").asText()));
      case "ConsentRecorded" -> {
        if (!"service".equals(p.path("purpose").asText())) return;
        OffsetDateTime at = OffsetDateTime.parse(p.path("at").asText());
        ConsentView current = consents.findById(p.path("customerId").asText()).orElse(null);
        if (current != null && current.getUpdatedAt().isAfter(at)) return; // an older decision arriving late
        consents.save(new ConsentView(p.path("customerId").asText(), p.path("granted").asBoolean(), p.path("termsVersion").asText(),
            p.path("privacyNoticeVersion").asText(), at));
      }
      case "SettingsChanged" -> {
        JsonNode pol = p.path("policies");
        if (pol.hasNonNull("termsVersion")) {
          policies.save(new PolicyView(pol.get("termsVersion").asText(), pol.path("privacyNoticeVersion").asText()));
        }
        for (JsonNode product : p.path("products")) {
          products.save(new ProductView(product.path("name").asText(), product.path("priceInr").asInt(), product.path("available").asBoolean()));
        }
        // Prices per city, offers, cities served and switches, for quotes and bookings.
        com.fasterxml.jackson.databind.node.ObjectNode pricing = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode();
        for (String part : new String[] {"products", "offers", "cities", "features"}) {
          if (p.has(part)) pricing.set(part, p.get(part));
        }
        if (pricingViews != null) pricingViews.save(new PricingView(pricing.toString()));
      }
      case "EvidenceStored" -> evidence.save(new EvidenceView(p.path("evidenceId").asText(), p.path("jobId").asText(),
          p.path("checklistItemId").asText(), p.path("fileName").asText(), p.path("storedAt").asText(), p.path("createdBy").asText()));
      case "PropertiesMerged" -> {
        // Jobs follow the record that is kept (same customer only; property-service checked that).
        for (InspectionJob job : jobs.findByPropertyId(p.path("from").asText())) {
          job.moveToProperty(p.path("into").asText(), p.path("intoTitle").asText(job.getPropertyTitle()));
          jobs.save(job);
        }
      }
      case "DisputeRefundDecided" -> {
        // Support decided a dispute with a refund: the job's payment moves to "refund pending" for operations to pay out.
        String jobId = p.path("jobId").asText();
        if (jobId.isEmpty() || jobService == null) return;
        try {
          jobService.apply(jobId, new JobAction.StartRefund(p.path("reason").asText()), p.path("decidedBy").asText("Support"));
        } catch (JobService.WorkflowConflict | ApiProblem e) {
          log.warn("Dispute refund for {} not applied: {}", jobId, e.getMessage());
        }
      }
      default -> { }
    }
  }
}
