package com.pi.property.passport;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import tools.jackson.databind.JsonNode;

/**
 * An owner's request to correct a published Passport record (packages/domain/src/passport-sharing.ts). An accepted one is
 * shown with the record; the record itself is never silently rewritten.
 */
public record Correction(String id, String propertyId, String ownerId, String eventId, String eventTitle, String text, List<String> documentIds,
    String status, String createdAt, String decidedAt, String decidedBy, String staffNote) {

  Correction withStatus(String next) {
    return new Correction(id, propertyId, ownerId, eventId, eventTitle, text, documentIds, next, createdAt, decidedAt, decidedBy, staffNote);
  }

  Correction decided(String decision, String at, String by, String note) {
    return new Correction(id, propertyId, ownerId, eventId, eventTitle, text, documentIds, decision, createdAt, at, by, note);
  }

  Correction movedTo(String property) {
    return new Correction(id, property, ownerId, eventId, eventTitle, text, documentIds, status, createdAt, decidedAt, decidedBy, staffNote);
  }

  /** Account deletion: the decision stays with the property record, the owner's words and the link to them do not. */
  Correction erased(String pseudonym) {
    return new Correction(id, propertyId, pseudonym, eventId, eventTitle, "", List.of(), status.equals("OPEN") ? "WITHDRAWN" : status, createdAt,
        decidedAt, decidedBy, staffNote);
  }

  static List<String> problems(JsonNode event, String text, List<String> documentIds, Set<String> known) {
    List<String> out = new ArrayList<>();
    if (event == null) out.add("Choose the Passport record to correct.");
    else if (event.path("ownerEntry").asBoolean(false)) out.add("This is your own entry: withdraw it and add it again instead.");
    if (text.length() < 10 || text.length() > 1200) out.add("Say what is wrong and what it should say (10 to 1200 characters).");
    if (documentIds.size() > 5) out.add("Attach up to 5 documents.");
    if (!known.containsAll(documentIds)) out.add("Attach documents you have uploaded for this property.");
    return out;
  }

  /** Why staff cannot record this decision, or null. */
  String decisionProblem(String decision, String note) {
    if (!status.equals("OPEN")) return "This request has already been decided or withdrawn.";
    if (note.length() < 10) {
      return decision.equals("ACCEPTED") ? "Write the correction as it should appear on the record (at least 10 characters)."
          : "Tell the owner why the record stays as it is (at least 10 characters).";
    }
    return note.length() > 600 ? "Keep the note under 600 characters." : null;
  }
}
