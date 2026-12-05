package com.pi.inspection.api;

import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.JobStatus;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Operations API (OpenAPI: /v1/ops/jobs). The gateway enforces authentication; roles arrive as headers for now. */
@RestController
public class JobController {
  private final JobService service;

  public JobController(JobService service) {
    this.service = service;
  }

  @GetMapping("/v1/ops/jobs")
  public List<InspectionJob> list(@RequestParam(required = false) JobStatus status) {
    return service.list(status);
  }

  @GetMapping("/v1/ops/jobs/{id}")
  public InspectionJob get(@PathVariable String id) {
    return service.get(id);
  }

  @PostMapping("/v1/ops/jobs/{id}/actions")
  public InspectionJob act(@PathVariable String id, @RequestBody JobAction action,
      @RequestHeader(value = "X-Actor-Id", defaultValue = "operations") String actor) {
    return service.apply(id, action, actor);
  }

  @ExceptionHandler(JobService.WorkflowConflict.class)
  public ProblemDetail conflict(JobService.WorkflowConflict e) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
    problem.setTitle("Not allowed in the current state");
    return problem;
  }
}
