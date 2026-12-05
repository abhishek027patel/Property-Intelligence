package com.pi.inspection.outbox;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;

/** Transactional outbox row (SSOT 50, A.30). Written in the same transaction as the aggregate change. */
@Entity
@Table(name = "outbox")
public class OutboxEvent {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
  @Column(name = "event_id", nullable = false, unique = true) private UUID eventId;
  @Column(name = "event_type", nullable = false) private String eventType;
  @Column(name = "aggregate_id", nullable = false) private String aggregateId;
  @Column(nullable = false, columnDefinition = "text") private String payload;
  @Column(name = "created_at", nullable = false) private OffsetDateTime createdAt;
  @Column(name = "published_at") private OffsetDateTime publishedAt;

  protected OutboxEvent() {}

  public OutboxEvent(String eventType, String aggregateId, String payload) {
    this.eventId = UUID.randomUUID();
    this.eventType = eventType;
    this.aggregateId = aggregateId;
    this.payload = payload;
    this.createdAt = OffsetDateTime.now();
  }

  public UUID getEventId() { return eventId; }
  public String getEventType() { return eventType; }
  public String getAggregateId() { return aggregateId; }
  public String getPayload() { return payload; }
  public void markPublished() { this.publishedAt = OffsetDateTime.now(); }
}
