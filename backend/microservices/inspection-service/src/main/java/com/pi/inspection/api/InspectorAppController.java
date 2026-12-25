package com.pi.inspection.api;

import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import com.pi.inspection.domain.DraftRecord;
import com.pi.inspection.domain.DraftRecordRepository;
import com.pi.inspection.domain.InspectionDraft;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.InspectionRules;
import com.pi.inspection.domain.InspectorProfile;
import com.pi.inspection.domain.InspectorProfileRepository;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Inspector API (SSOT 34, 71). Inspectors see and change only jobs assigned to them (404 for others, so job ids are not
 * confirmed); staff who can view jobs see all. The server re-checks the same completeness rules as the app.
 */
@RestController
public class InspectorAppController {
  private final InspectionJobRepository jobs;
  private final InspectorProfileRepository inspectors;
  private final ChecklistRecordRepository checklists;
  private final DraftRecordRepository drafts;
  private final JobService jobService;

  public InspectorAppController(InspectionJobRepository jobs, InspectorProfileRepository inspectors, ChecklistRecordRepository checklists,
      DraftRecordRepository drafts, JobService jobService) {
    this.jobs = jobs;
    this.inspectors = inspectors;
    this.checklists = checklists;
    this.drafts = drafts;
    this.jobService = jobService;
  }

  /** The job as the inspector app needs it (InspectionJob in packages/domain/src/inspection.ts). */
  public record InspectorJob(String id, String propertyId, String propertyTitle, String address, OffsetDateTime scheduledAt,
      String accessContact, String customerNotes, String checklistId) {
    static InspectorJob of(InspectionJob j) {
      return new InspectorJob(j.getId(), j.getPropertyId(), j.getPropertyTitle(), j.getAddress(), j.getScheduledAt(),
          j.getAccessContact().isEmpty() ? "Operations will share access details" : j.getAccessContact(), j.getCustomerNotes(), j.getChecklistId());
    }
  }

  @GetMapping("/v1/inspector/jobs")
  public List<InspectorJob> list(HttpServletRequest request) {
    Actor actor = inspector(request);
    Set<String> mine = profileIds(actor);
    return jobs.findAllByOrderByRequestedAtDesc().stream()
        .filter(j -> j.getChecklistId() != null && (mine == null || (j.getInspectorId() != null && mine.contains(j.getInspectorId()))))
        .map(InspectorJob::of).toList();
  }

  @GetMapping("/v1/inspector/jobs/{jobId}/checklist")
  public List<Checklist.Item> checklist(@PathVariable String jobId, HttpServletRequest request) {
    return checklistFor(own(inspector(request), jobId));
  }

  @GetMapping("/v1/inspector/jobs/{jobId}/draft")
  public InspectionDraft draft(@PathVariable String jobId, HttpServletRequest request) {
    InspectionJob job = own(inspector(request), jobId);
    InspectionDraft draft = drafts.findById(jobId).map(DraftRecord::getBody).orElseThrow(() -> ApiProblem.notFound("Draft for " + jobId));
    return closed(job, draft) ? draft : draft.notSubmitted();
  }

  @PutMapping("/v1/inspector/jobs/{jobId}/draft")
  @Transactional
  public InspectionDraft saveDraft(@PathVariable String jobId, @Valid @RequestBody InspectionDraft draft, HttpServletRequest request) {
    InspectionJob job = own(inspector(request), jobId);
    if (!jobId.equals(draft.jobId())) throw new ApiProblem(HttpStatus.BAD_REQUEST, "job-mismatch", "Draft belongs to another job", null);
    DraftRecord current = drafts.findById(jobId).orElse(null);
    if (current != null && closed(job, current.getBody())) throw conflict("This inspection was already submitted.");
    if (current != null && OffsetDateTime.parse(current.getBody().updatedAt()).isAfter(OffsetDateTime.parse(draft.updatedAt()))) {
      throw conflict("The server has a newer version of this draft. Download it before saving.");
    }
    DraftRecord record = current == null ? new DraftRecord(draft.notSubmitted()) : current;
    record.set(draft.notSubmitted());
    return drafts.save(record).getBody();
  }

  @PostMapping("/v1/inspector/jobs/{jobId}/submit")
  @Transactional
  public InspectionJob submit(@PathVariable String jobId, HttpServletRequest request) {
    Actor actor = inspector(request);
    InspectionJob job = own(actor, jobId);
    DraftRecord stored = drafts.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Draft for " + jobId));
    if (closed(job, stored.getBody())) throw conflict("This inspection was already submitted.");
    List<Checklist.Item> checklist = checklistFor(job);
    InspectionRules.SubmissionCheck check = InspectionRules.checkSubmission(stored.getBody(), checklist);
    if (!check.ready()) {
      List<ApiProblem.FieldError> errors = new ArrayList<>();
      if (check.notCheckedIn()) errors.add(new ApiProblem.FieldError("checkedInAt", "required", "Check in on arrival"));
      check.incomplete().forEach(i -> i.problems().forEach(p ->
          errors.add(new ApiProblem.FieldError("results." + i.itemId(), p, InspectionRules.PROBLEM_TEXT.get(p)))));
      check.roomIssues().forEach(r -> r.problems().forEach(m -> errors.add(new ApiProblem.FieldError("rooms." + r.roomId(), "invalid", m))));
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "inspection-incomplete", "Inspection is not complete",
          check.incomplete().size() + " items need attention.", errors);
    }
    InspectionJob submitted = jobService.apply(jobId, new JobAction.Submit(), actor.name().isEmpty() ? actor.id() : actor.name());
    stored.set(stored.getBody().submitted(OffsetDateTime.now().toString()));
    drafts.save(stored);
    // QA reviews what the inspector recorded: one item per issue (or one "confirm coverage" item).
    submitted.setQa(InspectionRules.qaItems(stored.getBody(), checklist));
    return jobs.save(submitted);
  }

  /** Submitted and still closed: a job in progress with a submitted draft was sent back by QA, so it is open again. */
  static boolean closed(InspectionJob job, InspectionDraft draft) {
    return draft.submittedAt() != null && job.getStatus() != JobStatus.IN_PROGRESS;
  }

  private Actor inspector(HttpServletRequest request) {
    Actor actor = Actor.from(request);
    if (!actor.can("inspector_app.use") && !actor.can("jobs.view")) {
      throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Not allowed for this role", "Needs inspector_app.use.");
    }
    return actor;
  }

  /** Profile ids of the signed-in inspector, or null for staff who see every job. */
  private Set<String> profileIds(Actor actor) {
    if (actor.can("jobs.view")) return null;
    return inspectors.findAll().stream().filter(p -> p.isUser(actor.id())).map(InspectorProfile::getId).collect(Collectors.toSet());
  }

  private InspectionJob own(Actor actor, String jobId) {
    Set<String> mine = profileIds(actor);
    return jobs.findById(jobId)
        .filter(j -> j.getChecklistId() != null && (mine == null || (j.getInspectorId() != null && mine.contains(j.getInspectorId()))))
        .orElseThrow(() -> ApiProblem.notFound("Job " + jobId));
  }

  /** The checklist version pinned when the job was scheduled. */
  private List<Checklist.Item> checklistFor(InspectionJob job) {
    return checklists.findById(job.getChecklistId()).map(ChecklistRecord::getBody).map(Checklist::items)
        .orElseThrow(() -> new IllegalStateException("Checklist " + job.getChecklistId() + " is missing"));
  }

  private static ApiProblem conflict(String detail) {
    return new ApiProblem(HttpStatus.CONFLICT, "conflict", "Not allowed in the current state", detail);
  }
}
