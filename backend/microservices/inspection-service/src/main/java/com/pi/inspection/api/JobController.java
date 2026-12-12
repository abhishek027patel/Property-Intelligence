package com.pi.inspection.api;

import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.security.Access;
import com.pi.inspection.security.Actor;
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
    // Inspectors act only on jobs assigned to them (SSOT 140.3). Inspector profiles (and their sign-in user id) move here
    // with the inspectors slice; until then the assignment must name the signed-in user.
    if (!actor.can("jobs.view") && !actor.id().equals(service.get(id).getInspectorId())) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not your job");
    }
    return service.apply(id, action, actor.name().isEmpty() ? actor.id() : actor.name());
  }

  /** Internal notes (staff only, never shown to customers). */
  @PutMapping("/v1/ops/jobs/{id}/notes")
  public InspectionJob notes(@PathVariable String id, @Valid @RequestBody NotesRequest body, HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    return service.saveNotes(id, body.internalNotes());
  }

  public record NotesRequest(@NotNull @Size(max = 5000) String internalNotes) {}

  @ExceptionHandler(JobService.WorkflowConflict.class)
  public ProblemDetail conflict(JobService.WorkflowConflict e) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
    problem.setTitle("Not allowed in the current state");
    return problem;
  }
}
