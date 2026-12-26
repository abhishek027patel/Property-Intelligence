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
import com.pi.inspection.domain.JobState.QaDecision;
import com.pi.inspection.readmodel.EvidenceView;
import com.pi.inspection.readmodel.EvidenceViewRepository;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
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
      String accessContact, String customerNotes, String checklistId, ReturnedWork returned) {
    static InspectorJob of(InspectionJob j) {
      return new InspectorJob(j.getId(), j.getPropertyId(), j.getPropertyTitle(), j.getAddress(), j.getScheduledAt(),
          j.getAccessContact().isEmpty() ? "Operations will share access details" : j.getAccessContact(), j.getCustomerNotes(), j.getChecklistId(), ReturnedWork.of(j));
    }
  }

  public record Change(String title, String note) {}

  /** What the inspector has to correct (returnedWork in inspection-handoff.ts); null when the inspection is not back with them. */
  public record ReturnedWork(OffsetDateTime at, String reason, List<Change> changes) {
    static ReturnedWork of(InspectionJob j) {
      if (j.getStatus() != JobStatus.IN_PROGRESS || j.getReturned() == null) return null;
      return new ReturnedWork(j.getReturned().at(), j.getReturned().reason(),
          j.getQa().stream().filter(q -> q.decision() == QaDecision.CHANGES_REQUESTED).map(q -> new Change(q.title(), q.note())).toList());
    }
  }

  /** The draft, and what QA asked to change. */
  public record DraftView(String jobId, String checkedInAt, Map<String, InspectionDraft.ItemResult> results, List<InspectionDraft.Room> rooms,
      String submittedAt, String updatedAt, ReturnedWork returned) {}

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
  public DraftView draft(@PathVariable String jobId, HttpServletRequest request) {
    InspectionJob job = own(inspector(request), jobId);
    InspectionDraft draft = drafts.findById(jobId).map(DraftRecord::getBody).orElseThrow(() -> ApiProblem.notFound("Draft for " + jobId));
    return new DraftView(draft.jobId(), draft.checkedInAt(), draft.results(), draft.rooms(), closed(job, draft) ? draft.submittedAt() : null,
        draft.updatedAt(), ReturnedWork.of(job));
  }

  @PutMapping("/v1/inspector/jobs/{jobId}/draft")
  @Transactional
  public InspectionDraft saveDraft(@PathVariable String jobId, @Valid @RequestBody InspectionDraft draft, HttpServletRequest request) {
    Actor actor = inspector(request);
    InspectionJob job = own(actor, jobId);
    if (!jobId.equals(draft.jobId())) throw new ApiProblem(HttpStatus.BAD_REQUEST, "job-mismatch", "Draft belongs to another job", null);
    DraftRecord current = drafts.findById(jobId).orElse(null);
    if (current != null && closed(job, current.getBody())) throw ApiProblem.conflict("This inspection was already submitted.");
    String basedOn = request.getHeader("If-Match");
    if (current != null && !mayReplace(current.getBody().updatedAt(), draft.updatedAt(), basedOn == null ? null : basedOn.replace("\"", ""))) {
      throw ApiProblem.conflict("The server has other work on this inspection. Download it before saving.");
    }
    DraftRecord record = current == null ? new DraftRecord(draft.notSubmitted()) : current;
    record.set(draft.notSubmitted());
    InspectionDraft saved = drafts.save(record).getBody();
    if (draft.checkedInAt() != null) startIfScheduled(job, actor);
    return saved;
  }

  /**
   * A draft replaces the stored one only if it was made from it, or is the same copy sent again (mayReplaceDraft in
   * inspection-sync.ts). Clocks do not decide which is newer work.
   */
  public static boolean mayReplace(String stored, String sent, String basedOn) {
    Instant now = OffsetDateTime.parse(stored).toInstant();
    return now.equals(OffsetDateTime.parse(sent).toInstant()) || now.equals(moment(basedOn));
  }

  private static Instant moment(String text) {
    try {
      return text == null ? null : OffsetDateTime.parse(text).toInstant();
    } catch (DateTimeParseException e) {
      return null;
    }
  }

  /** Checking in starts the inspection. The apps may be offline then, so the draft that says so starts it. */
  private void startIfScheduled(InspectionJob job, Actor actor) {
    if (job.getStatus() == JobStatus.SCHEDULED) jobService.apply(job.getId(), new JobAction.Start(), actor.id());
  }

  @PostMapping("/v1/inspector/jobs/{jobId}/submit")
  @Transactional
  public InspectionJob submit(@PathVariable String jobId, HttpServletRequest request) {
    Actor actor = inspector(request);
    InspectionJob job = own(actor, jobId);
    DraftRecord stored = drafts.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Draft for " + jobId));
    if (closed(job, stored.getBody())) throw ApiProblem.conflict("This inspection was already submitted.");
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
    checkPhotos(jobId, stored.getBody(), checklist);
    startIfScheduled(job, actor);
    InspectionJob submitted = jobService.apply(jobId, new JobAction.Submit(), actor.id());
    stored.set(stored.getBody().submitted(OffsetDateTime.now().toString()));
    drafts.save(stored);
    // QA reviews what the inspector recorded: one item per issue (or one "confirm coverage" item).
    submitted.setQa(InspectionRules.qaItems(stored.getBody(), checklist));
    return jobs.save(submitted);
  }

  private EvidenceViewRepository evidence;
  private long waitMs;

  /** The files that arrived; set by Spring, absent in older unit tests. */
  @Autowired(required = false)
  void setEvidence(EvidenceViewRepository evidence, @Value("${app.evidence.wait-ms:6000}") long waitMs) {
    this.evidence = evidence;
    this.waitMs = waitMs;
  }

  /**
   * Evidence is a stored file, not a number an app sends: each photo must have arrived, for this job and this item.
   * evidence-service tells us through an event, so one that was uploaded a moment ago gets a few seconds to show up.
   */
  private void checkPhotos(String jobId, InspectionDraft draft, List<Checklist.Item> checklist) {
    if (evidence == null) return;
    long until = System.currentTimeMillis() + waitMs;
    List<ApiProblem.FieldError> missing;
    while (!(missing = lostPhotos(jobId, draft, checklist)).isEmpty() && System.currentTimeMillis() < until) {
      try {
        Thread.sleep(500);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        break;
      }
    }
    if (!missing.isEmpty()) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "photo-not-stored", "Some photos are missing",
          missing.stream().map(ApiProblem.FieldError::message).collect(Collectors.joining(" ")), missing);
    }
  }

  private List<ApiProblem.FieldError> lostPhotos(String jobId, InspectionDraft draft, List<Checklist.Item> checklist) {
    Map<String, String> photos = evidence.findByJobIdOrderByStoredAtAscIdAsc(jobId).stream()
        .collect(Collectors.toMap(EvidenceView::getId, EvidenceView::getChecklistItemId));
    List<ApiProblem.FieldError> missing = new ArrayList<>();
    for (Checklist.Item item : checklist) {
      InspectionDraft.ItemResult r = draft.results().get(item.id());
      long lost = r == null ? 0 : r.photoEvidenceIds().stream().filter(e -> !item.id().equals(photos.get(e))).count();
      if (lost == 0) continue;
      String them = lost == 1 ? "it" : "them";
      missing.add(new ApiProblem.FieldError("results." + item.id(), "photo-not-stored", item.label() + ": " + (lost == 1 ? "a photo is" : lost + " photos are")
          + " not on the server. Remove " + them + " and take " + them + " again."));
    }
    return missing;
  }

  /** Submitted and still closed: a job in progress with a submitted draft was sent back by QA, so it is open again. */
  static boolean closed(InspectionJob job, InspectionDraft draft) {
    return draft.submittedAt() != null && job.getStatus() != JobStatus.IN_PROGRESS;
  }

  private Actor inspector(HttpServletRequest request) {
    return Actor.from(request).requireAny("inspector_app.use", "jobs.view");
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
}
