package com.pi.property.passport;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * What the person with the link sees (toSharedView in packages/domain/src/passport-sharing.ts). An allow-list: a field is
 * shared because it is named here, never because the report has it.
 */
final class SharedPassport {
  private static final String[] EVENT = {"id", "date", "title", "kind", "verification", "provider", "actualCost", "evidenceCount", "warranty"};
  private static final String[] REPORT = {"issuedAt", "reviewerLabel", "confidence", "decisionSignal", "decisionDetail", "remediation", "remediationNote", "systems", "basis"};
  private static final String[] FINDING = {"id", "title", "system", "location", "summary", "severity", "confidence", "verification", "issue", "estimate",
      "professionalReview", "recommendation"};
  private static final String NOTICE = "The Property Passport is a structured record of what we know about this property and how it is known. "
      + "It is not a legal title certificate and not a guarantee that the history is complete.";
  private static final List<String> NEVER = List.of("Your purchase figures (price, loan, comparable sales)", "Your name, phone number, e-mail and payments",
      "Vendor quotes and projects", "Inspection photos and document files");

  private SharedPassport() {}

  static ObjectNode of(ObjectMapper mapper, JsonNode workspace, Share s) {
    ObjectNode view = mapper.createObjectNode();
    view.put("recipientName", s.recipientName()).put("relationship", s.relationship()).put("scope", s.scope());
    view.put("sharedOn", s.createdAt()).put("expiresAt", s.expiresAt());
    copy(workspace.path("property"), view.putObject("property"), "id", "title", "location", "type");

    List<JsonNode> events = new ArrayList<>();
    workspace.path("records").path("passport").forEach(events::add);
    events.sort(Comparator.comparing((JsonNode e) -> e.path("date").asString()).reversed());
    ArrayNode passport = view.putArray("passport");
    for (JsonNode e : events) {
      ObjectNode n = copy(e, passport.addObject(), EVENT);
      n.put("ownerReported", e.path("ownerEntry").asBoolean(false)).put("documentCount", e.path("documents").size());
      if (s.includeDocuments()) copy(e, n, "documents");
      if (!e.path("corrections").isEmpty()) copy(e, n, "corrections");
    }

    if (s.scope().equals("PASSPORT_AND_REPORT")) {
      JsonNode r = workspace.path("report");
      ObjectNode report = copy(r, view.putObject("report"), REPORT);
      ArrayNode findings = report.putArray("findings");
      for (JsonNode f : r.path("findings")) copy(f, findings.addObject(), FINDING).put("evidenceCount", f.path("evidence").size());
    } else {
      view.putNull("report");
    }

    if (s.includeDocuments()) {
      ArrayNode documents = view.putArray("documents");
      for (JsonNode d : workspace.path("records").path("documents")) copy(d, documents.addObject(), "type", "status", "documentDate");
      ArrayNode missing = view.putArray("missingDocuments");
      for (JsonNode d : workspace.path("records").path("missingDocuments")) missing.add(d.path("type").asString());
    } else {
      view.putNull("documents").putNull("missingDocuments");
    }
    view.put("notice", NOTICE);
    NEVER.forEach(view.putArray("neverShared")::add);
    return view;
  }

  private static ObjectNode copy(JsonNode from, ObjectNode to, String... fields) {
    for (String f : fields) if (from.has(f)) to.set(f, from.get(f));
    return to;
  }
}
