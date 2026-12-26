package com.pi.inspection.api;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.payments.PaymentLinks;
import com.pi.inspection.security.Access;
import com.pi.inspection.security.Actor;
import java.util.Map;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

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

  private PaymentLinks payments;

  /** Closes a payment link; set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setPayments(PaymentLinks payments) {
    this.payments = payments;
  }

  @GetMapping("/v1/ops/jobs")
  public ResponseEntity<List<InspectionJob>> list(@RequestParam(required = false) String status, HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    if ("current".equals(request.getParameter("view"))) return ResponseEntity.ok(service.current());
    Paging page = Paging.of(request);
    return page.answer(service.list(status, page), InspectionJob::getId, j -> j);
  }

  @GetMapping("/v1/ops/jobs/{id}")
  public InspectionJob get(@PathVariable String id, HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    return service.get(id);
  }

  @PostMapping("/v1/ops/jobs/{id}/actions")
  public InspectionJob act(@PathVariable String id, @Valid @RequestBody JobAction action, HttpServletRequest request) {
    Actor actor = Actor.from(request);
    actor.require(Access.JOB_ACTION_PERMISSION.get(JobAction.type(action)));
    if (action instanceof JobAction.MarkPaid || action instanceof JobAction.MarkRefunded) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "record-the-money", "Record the payment or refund itself",
          "Use /v1/admin/payments with the amount, method and reference. The job follows.");
    }
    if (action instanceof JobAction.Submit) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "submit-the-inspection", "Submit the inspection itself",
          "Use /v1/inspector/jobs/{jobId}/submit, which checks that it is complete. The job follows.");
    }
    // Inspectors act only on jobs assigned to them (SSOT 140.3): profile id, or the profile's linked Keycloak user.
    if (!actor.can("jobs.view") && !service.isAssignedTo(id, actor.id())) {
      throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Not your job", null);
    }
    Map<String, Object> was = AuditDetail.active() ? state(service.get(id)) : null;
    InspectionJob after = service.apply(id, action, actor.id());
    if (action instanceof JobAction.Cancel && payments != null) payments.close(after); // the customer can no longer pay
    if (AuditDetail.active()) {
      Map<String, Object> now = state(after);
      if (now != null) now.put("action", JobAction.fields(action));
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
}
