package com.pi.inspection.readmodel;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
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
    switch (envelope.path("eventType").asString()) {
      case "PropertyCreated" -> properties.save(new PropertyView(p.path("propertyId").asString(), p.path("title").asString(),
          p.path("location").asString(), p.path("address").asString(p.path("location").asString()), p.path("type").asString(), p.path("createdBy").asString()));
      case "ConsentRecorded" -> {
        if (!"service".equals(p.path("purpose").asString())) return;
        OffsetDateTime at = OffsetDateTime.parse(p.path("at").asString());
        ConsentView current = consents.findById(p.path("customerId").asString()).orElse(null);
        if (current != null && current.getUpdatedAt().isAfter(at)) return; // an older decision arriving late
        consents.save(new ConsentView(p.path("customerId").asString(), p.path("granted").asBoolean(), p.path("termsVersion").asString(),
            p.path("privacyNoticeVersion").asString(), at));
      }
      case "SettingsChanged" -> {
        JsonNode pol = p.path("policies");
        if (pol.hasNonNull("termsVersion")) {
          policies.save(new PolicyView(pol.get("termsVersion").asString(), pol.path("privacyNoticeVersion").asString()));
        }
        for (JsonNode product : p.path("products")) {
          products.save(new ProductView(product.path("name").asString(), product.path("priceInr").asInt(), product.path("available").asBoolean()));
        }
        // Prices per city, offers, cities served and switches, for quotes and bookings.
        tools.jackson.databind.node.ObjectNode pricing = tools.jackson.databind.node.JsonNodeFactory.instance.objectNode();
        for (String part : new String[] {"products", "offers", "cities", "features"}) {
          if (p.has(part)) pricing.set(part, p.get(part));
        }
        if (pricingViews != null) pricingViews.save(new PricingView(pricing.toString()));
      }
      case "EvidenceStored" -> evidence.save(new EvidenceView(p.path("evidenceId").asString(), p.path("jobId").asString(),
          p.path("checklistItemId").asString(), p.path("fileName").asString(), p.path("storedAt").asString(), p.path("createdBy").asString(),
          p.hasNonNull("contentType") ? p.get("contentType").asString() : null));
      case "PropertiesMerged" -> {
        // Jobs follow the record that is kept (same customer only; property-service checked that).
        for (InspectionJob job : jobs.findByPropertyId(p.path("from").asString())) {
          job.moveToProperty(p.path("into").asString(), p.path("intoTitle").asString(job.getPropertyTitle()));
          jobs.save(job);
        }
      }
      case "DisputeRefundDecided" -> {
        // Support decided a dispute with a refund: the job's payment moves to "refund pending" for operations to pay out.
        String jobId = p.path("jobId").asString();
        if (jobId.isEmpty() || jobService == null) return;
        try {
          jobService.apply(jobId, new JobAction.StartRefund(p.path("reason").asString()), p.path("decidedBy").asString("Support"));
        } catch (JobService.WorkflowConflict | ApiProblem e) {
          log.warn("Dispute refund for {} not applied: {}", jobId, e.getMessage());
        }
      }
      default -> { }
    }
  }
}
