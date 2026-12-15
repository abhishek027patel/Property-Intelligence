package com.pi.inspection.payments;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/** PaymentRecorded: the amount and method, for notifications and the audit log; never card or account details. */
@Component
public class PaymentEvents {
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public PaymentEvents(OutboxRepository outbox, ObjectMapper mapper) {
    this.outbox = outbox;
    this.mapper = mapper;
  }

  public void recorded(PaymentRecord r) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("recordId", r.getId());
    payload.put("jobId", r.getJobId());
    payload.put("kind", r.getKind());
    payload.put("amountInr", r.getAmountInr());
    payload.put("method", r.getMethod());
    payload.put("recordedBy", r.getRecordedBy());
    try {
      outbox.save(new OutboxEvent("PaymentRecorded", r.getJobId(), mapper.writeValueAsString(payload)));
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }
}
