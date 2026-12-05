package com.pi.inspection.outbox;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Relays outbox rows to Kafka/Redpanda when app.kafka.enabled=true. With Kafka disabled, events stay in the
 * outbox (nothing is lost) and are published once the broker is configured.
 */
@Component
public class OutboxPublisher {
  private static final Logger log = LoggerFactory.getLogger(OutboxPublisher.class);
  private final OutboxRepository outbox;
  private final ObjectProvider<KafkaTemplate<String, String>> kafka;
  private final ObjectMapper mapper;
  private final boolean enabled;
  private final String topic;

  public OutboxPublisher(OutboxRepository outbox, ObjectProvider<KafkaTemplate<String, String>> kafka, ObjectMapper mapper,
      @Value("${app.kafka.enabled:false}") boolean enabled, @Value("${app.kafka.topic:inspection.events}") String topic) {
    this.outbox = outbox;
    this.kafka = kafka;
    this.mapper = mapper;
    this.enabled = enabled;
    this.topic = topic;
  }

  @Scheduled(fixedDelayString = "${app.outbox.poll-ms:1000}")
  @Transactional
  public void publishPending() {
    if (!enabled) return;
    KafkaTemplate<String, String> template = kafka.getIfAvailable();
    if (template == null) return;
    for (OutboxEvent event : outbox.findTop100ByPublishedAtIsNullOrderByIdAsc()) {
      try {
        template.send(topic, event.getAggregateId(), EventEnvelope.toJson(mapper, event, "inspection-service")).get(10, TimeUnit.SECONDS);
        event.markPublished();
      } catch (Exception e) {
        log.warn("Publishing {} failed; will retry", event.getEventId(), e);
        return;
      }
    }
  }
}
