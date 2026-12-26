package com.pi.property.readmodel;

import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.passport.PassportService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Keeps the documents and support cases shown on the staff property page, and the vendors' confirmed work in the Passport,
 * from document-service events (backend/contracts/events/README.md). Each event carries the current state, so replays are harmless.
 */
@Component
public class BackofficeEventsListener {
  private final DocumentViewRepository documents;
  private final CaseViewRepository cases;
  private final PartnerViewRepository partners;
  private final PropertyRepository properties;
  private final PassportService passport;
  private final ObjectMapper mapper;

  private FeatureViewRepository features;

  /** The online payment switch; set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  public void setFeatures(FeatureViewRepository features) {
    this.features = features;
  }

  public BackofficeEventsListener(DocumentViewRepository documents, CaseViewRepository cases, PartnerViewRepository partners,
      PropertyRepository properties, PassportService passport, ObjectMapper mapper) {
    this.partners = partners;
    this.properties = properties;
    this.passport = passport;
    this.documents = documents;
    this.cases = cases;
    this.mapper = mapper;
  }

  @KafkaListener(topics = "${app.kafka.backoffice-topic:backoffice.events}", groupId = "property-service-backoffice",
      autoStartup = "${app.kafka.enabled:false}")
  public void onMessage(String message) throws Exception {
    apply(mapper.readTree(message));
  }

  /** Designs that use a property's report, so that a merge can say how many come along (design-service moves them itself). */
  @KafkaListener(topics = "${app.kafka.design-topic:design.events}", groupId = "property-service-design", autoStartup = "${app.kafka.enabled:false}")
  public void onDesignMessage(String message) throws Exception {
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
      case "QuoteRequested" -> partnerRecord(p, "requestId", PartnerView.REQUEST);
      case "VendorQuoteAccepted" -> partnerRecord(p, "projectId", PartnerView.PROJECT);
      case "VendorWorkPaid" -> passport.vendorWorkPaid(p);
      case "VendorWorkConfirmed" -> passport.addVendorWork(p, kept(p.path("propertyId").asString()));
      case "DesignCreated" -> partnerRecord(p, "designId", PartnerView.DESIGN);
      case "DesignReportUnlinked", "DesignDeleted" -> partners.deleteById(p.path("designId").asString());
      default -> { }
    }
  }

  private void partnerRecord(JsonNode p, String id, String kind) {
    // A design without a property has nothing to move.
    if (p.hasNonNull("propertyId")) partners.save(new PartnerView(p.path(id).asString(), kind, kept(p.get("propertyId").asString())));
  }

  /** Staff may have merged the property while the event was on its way. */
  private String kept(String propertyId) {
    return properties.findById(propertyId).map(Property::getMergedInto).orElse(propertyId);
  }
}
