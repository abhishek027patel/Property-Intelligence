package com.pi.inspection.api;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.Workflow;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class JobService {
  private final InspectionJobRepository jobs;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public JobService(InspectionJobRepository jobs, OutboxRepository outbox, ObjectMapper mapper) {
    this.jobs = jobs;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  public List<InspectionJob> list(JobStatus status) {
    return status == null ? jobs.findAllByOrderByRequestedAtDesc() : jobs.findByStatusOrderByRequestedAtDesc(status);
  }

  public InspectionJob get(String id) {
    return jobs.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job " + id + " was not found."));
  }

  /** Applies the action and records its event in the same transaction (outbox). */
  @Transactional
  public InspectionJob apply(String id, JobAction action, String actor) {
    InspectionJob job = get(id);
    Workflow.Result result = Workflow.apply(job.state(), action, actor, OffsetDateTime.now());
    if (result instanceof Workflow.Fail fail) throw new WorkflowConflict(fail.reason());
    Workflow.Ok ok = (Workflow.Ok) result;
    job.apply(ok.job());
    outbox.save(new OutboxEvent(ok.eventType(), id, json(eventPayload(job))));
    return jobs.save(job);
  }

  /** Staff-only notes; last write wins. The event names the job only — notes never leave this service. */
  @Transactional
  public InspectionJob saveNotes(String id, String internalNotes) {
    InspectionJob job = get(id);
    job.setInternalNotes(internalNotes);
    outbox.save(new OutboxEvent("InternalNotesChanged", id, json(Map.of("jobId", id))));
    return jobs.save(job);
  }

  /**
   * Every job event carries what other services keep a copy of (property-service shows the customer their jobs):
   * status and payment, never internal notes, QA or the audit trail.
   */
  static Map<String, Object> eventPayload(InspectionJob job) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("jobId", job.getId());
    payload.put("propertyId", job.getPropertyId());
    payload.put("customerId", job.getCustomerId());
    payload.put("product", job.getProduct());
    payload.put("priceInr", job.getPriceInr());
    payload.put("status", job.getStatus().name());
    payload.put("payment", job.getPayment().name());
    payload.put("requestedAt", job.getRequestedAt().toString());
    payload.put("scheduledAt", job.getScheduledAt() == null ? null : job.getScheduledAt().toString());
    return payload;
  }

  private String json(Map<String, Object> payload) {
    try {
      return mapper.writeValueAsString(payload);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  public static class WorkflowConflict extends RuntimeException {
    public WorkflowConflict(String reason) {
      super(reason);
    }
  }
}
