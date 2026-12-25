package com.pi.property.readmodel;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeps the documents and support cases shown on the staff property page, from document-service events
 * (backend/contracts/events/README.md). Each event carries the current state, so replays are harmless.
 */
@Component
public class BackofficeEventsListener {
  private final DocumentViewRepository documents;
  private final CaseViewRepository cases;
  private final ObjectMapper mapper;

  private FeatureViewRepository features;

  /** The online payment switch; set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  public void setFeatures(FeatureViewRepository features) {
    this.features = features;
  }

  public BackofficeEventsListener(DocumentViewRepository documents, CaseViewRepository cases, ObjectMapper mapper) {
    this.documents = documents;
    this.cases = cases;
    this.mapper = mapper;
  }

  @KafkaListener(topics = "${app.kafka.backoffice-topic:backoffice.events}", groupId = "property-service-backoffice",
      autoStartup = "${app.kafka.enabled:false}")
  public void onMessage(String message) throws Exception {
    apply(mapper.readTree(message));
  }

  @Transactional
  public void apply(JsonNode envelope) {
    JsonNode p = envelope.path("payload");
    switch (envelope.path("eventType").asString()) {
      case "DocumentChanged" -> {
        if (!p.path("stored").asBoolean(true)) documents.deleteById(p.path("documentId").asString());
        else documents.save(new DocumentView(p.path("documentId").asString(), p.path("propertyId").asString(), p.path("type").asString(),
            p.path("status").asString(), p.hasNonNull("reviewer") ? p.get("reviewer").asString() : null,
            p.path("customerView").isObject() ? p.get("customerView").toString() : null, OffsetDateTime.now()));
      }
      case "SupportCaseChanged" -> {
        if (p.path("propertyId").isNull() || p.path("propertyId").asString().isEmpty()) return;
        cases.save(new CaseView(p.path("caseId").asString(), p.path("propertyId").asString(), p.path("subject").asString(), p.path("kind").asString(),
            p.path("status").asString(), OffsetDateTime.now()));
      }
      case "SettingsChanged" -> {
        JsonNode features = p.path("features");
        if (features.isObject() && features.has("onlinePayments") && this.features != null) {
          this.features.save(new FeatureView("onlinePayments", features.get("onlinePayments").asBoolean(true)));
        }
      }
      default -> { }
    }
  }
}
