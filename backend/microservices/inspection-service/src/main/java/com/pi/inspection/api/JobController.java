package com.pi.inspection.api;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.security.Access;
import com.pi.inspection.security.Actor;
import java.util.Map;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Operations API (OpenAPI: /v1/ops/jobs). The caller comes from the gateway (X-Actor-*); permissions are the shared table
 * (Access, generated from packages/domain/src/access.ts), checked here as well as at the gateway.
 */
@RestController
public class JobController {
  private final JobService service;

  public JobController(JobService service) {
    this.service = service;
  }

  @GetMapping("/v1/ops/jobs")
  public List<InspectionJob> list(@RequestParam(required = false) JobStatus status, HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    return service.list(status);
  }

  @GetMapping("/v1/ops/jobs/{id}")
  public InspectionJob get(@PathVariable String id, HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    return service.get(id);
  }

  @PostMapping("/v1/ops/jobs/{id}/actions")
  public InspectionJob act(@PathVariable String id, @RequestBody JobAction action, HttpServletRequest request) {
    Actor actor = Actor.from(request);
    actor.require(Access.JOB_ACTION_PERMISSION.get(JobAction.type(action)));
    // Inspectors act only on jobs assigned to them (SSOT 140.3): profile id, or the profile's linked Keycloak user.
    if (!actor.can("jobs.view") && !service.isAssignedTo(id, actor.id())) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not your job");
    }
    Map<String, Object> was = AuditDetail.active() ? state(service.get(id)) : null;
    InspectionJob after = service.apply(id, action, actor.name().isEmpty() ? actor.id() : actor.name());
    if (AuditDetail.active()) {
      Map<String, Object> now = state(after);
      if (now != null) now.put("action", action);
      AuditDetail.describe("Job action " + JobAction.type(action), "job", id, was, now);
    }
    return after;
  }

  private static Map<String, Object> state(InspectionJob j) {
    if (j == null) return null;
    return AuditDetail.fields("status", j.getStatus().name(), "payment", j.getPayment().name(), "inspectorId", j.getInspectorId(),
        "scheduledAt", j.getScheduledAt());
  }

  /** Internal notes (staff only, never shown to customers). */
  @PutMapping("/v1/ops/jobs/{id}/notes")
  public InspectionJob notes(@PathVariable String id, @Valid @RequestBody NotesRequest body, HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    InspectionJob current = AuditDetail.active() ? service.get(id) : null;
    String was = current == null ? null : current.getInternalNotes();
    InspectionJob saved = service.saveNotes(id, body.internalNotes());
    AuditDetail.describe("Internal notes changed", "job", id, AuditDetail.fields("internalNotes", was), AuditDetail.fields("internalNotes", body.internalNotes()));
    return saved;
  }

  public record NotesRequest(@NotNull @Size(max = 5000) String internalNotes) {}

  @ExceptionHandler(JobService.WorkflowConflict.class)
  public ProblemDetail conflict(JobService.WorkflowConflict e) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
    problem.setTitle("Not allowed in the current state");
    return problem;
  }
}
