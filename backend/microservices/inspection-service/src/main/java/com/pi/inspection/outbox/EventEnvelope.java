package com.pi.inspection.outbox;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

/** Event envelope (SSOT 101). */
public record EventEnvelope(
    UUID eventId, String eventType, int eventVersion, OffsetDateTime occurredAt, String producer,
    String aggregateId, String correlationId, Map<String, Object> payload) {

  public static String toJson(ObjectMapper mapper, OutboxEvent event, String producer) {
    try {
      @SuppressWarnings("unchecked")
      Map<String, Object> payload = mapper.readValue(event.getPayload(), Map.class);
      return mapper.writeValueAsString(new EventEnvelope(
          event.getEventId(), event.getEventType(), 1, OffsetDateTime.now(), producer, event.getAggregateId(), null, payload));
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("Cannot serialise event " + event.getEventId(), e);
    }
  }
}
