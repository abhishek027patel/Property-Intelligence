package com.pi.inspection.api;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import com.pi.inspection.domain.DraftRecord;
import com.pi.inspection.domain.DraftRecordRepository;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.InspectorRules;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.ReportCorrection;
import com.pi.inspection.domain.ReportDraft;
import com.pi.inspection.domain.ReportDraft.DraftFinding;
import com.pi.inspection.domain.ReportDraft.DraftSystem;
import com.pi.inspection.domain.ReportRecord;
import com.pi.inspection.domain.ReportRecordRepository;
import com.pi.inspection.domain.ReportRules;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.stream.Stream;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * Report authoring (SSOT 140.4, 140.8): QA turns a submitted inspection into the customer report. Each save is a new,
 * kept version; saving needs If-Match (no silent overwrites). Approval is a job action gated on reportProblems.
 */
@RestController
public class ReportController {
  static final EnumSet<JobStatus> EDITABLE = EnumSet.of(JobStatus.SUBMITTED, JobStatus.QA_REVIEW);
  private static final java.util.regex.Pattern IF_MATCH = java.util.regex.Pattern.compile("^\"?(\\d+)\"?$");

  private final ReportRecordRepository reports;
  private final InspectionJobRepository jobs;
  private final DraftRecordRepository drafts;
  private final ChecklistRecordRepository checklists;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;
  private final JobService jobService;

  public ReportController(ReportRecordRepository reports, InspectionJobRepository jobs, DraftRecordRepository drafts,
      ChecklistRecordRepository checklists, OutboxRepository outbox, ObjectMapper mapper, JobService jobService) {
    this.reports = reports;
    this.jobs = jobs;
    this.drafts = drafts;
    this.checklists = checklists;
    this.outbox = outbox;
    this.mapper = mapper;
    this.jobService = jobService;
  }

  /** What a client may change (editSchema in the monolith). Identity, version and timestamps are set by the server. */
  public record EditRequest(LocalDate inspectedOn, @NotNull @Size(max = 140) String decisionSignal, @NotNull @Size(max = 4000) String summary,
      @NotNull @Size(max = 2000) String nextSteps, @NotNull @Size(max = 4000) String basis,
      @NotNull @Size(min = 6, max = 6) List<@Valid @NotNull SystemBody> systems, @NotNull @Size(max = 200) List<@Valid @NotNull FindingBody> findings) {}

  private static final String SYSTEM = "Structure|Electrical|Plumbing|Interior|Exterior|Documents";

  public record SystemBody(@NotNull @Pattern(regexp = SYSTEM) String system,
      @Pattern(regexp = "NOT_ASSESSED|NOT_ACCESSIBLE|LIMITED|ASSESSED") String coverage, @NotNull @Size(max = 1000) String note) {}

  public record FindingBody(@NotNull @Size(min = 1, max = 40) String id, @NotNull @Size(max = 200) String title,
      @NotNull @Pattern(regexp = SYSTEM) String system, @NotNull @Size(max = 200) String location, @NotNull @Size(max = 4000) String summary,
      @NotNull @Pattern(regexp = "CRITICAL|HIGH|MEDIUM|LOW") String severity, @NotNull @Pattern(regexp = "LOW|MEDIUM|HIGH") String confidenceBand,
      @NotNull @Size(max = 1000) String confidenceBasis,
      @NotNull @Pattern(regexp = "AI_DETECTED|EVIDENCE_RECORDED|INSPECTOR_OBSERVED|PROFESSIONALLY_VERIFIED") String verification,
      @NotNull Boolean needsQuote, @Min(0) @Max(1_000_000_000) Integer estimateMin, @Min(0) @Max(1_000_000_000) Integer estimateMax,
      @Size(max = 1200) String estimateBasis,
      @NotNull @Size(max = 2000) String recommendation, @NotNull @Pattern(regexp = "NOT_REQUIRED|REQUIRED|COMPLETED") String professionalReview, @Size(max = 200) String professional) {
    DraftFinding toDomain() {
      return new DraftFinding(id, title, system, location, summary, severity, confidenceBand, confidenceBasis, verification, needsQuote,
          estimateMin, estimateMax, estimateBasis, recommendation, professionalReview, professional);
    }
  }

  public record Summary(String jobId, int version, String updatedAt, String updatedBy, int openChecks) {}

  public record VersionInfo(int version, String savedAt, String savedBy) {}

  /** For the editor: a corrected copy is being made, and of which approved version. */
  public record RevisionView(String openedAt, String openedBy, int approvedVersion) {}

  public record ReportView(ReportDraft report, List<String> problems, List<DraftSystem> inspected, ReportRules.Correction correction, RevisionView revision,
      List<ReportCorrection> corrections, List<ReportCorrection.Corrected> corrected, List<VersionInfo> versions) {}

  @GetMapping("/v1/admin/reports")
  public ResponseEntity<List<Summary>> list(HttpServletRequest request) {
    requireView(Actor.from(request));
    Paging page = Paging.of(request);
    return page.answer(reports.findByJobIdGreaterThanOrderByJobIdAsc(page.after(), page.limit()), ReportRecord::getJobId, r -> new Summary(r.getJobId(), r.getCurrent().version(), r.getCurrent().updatedAt(),
        r.getCurrent().updatedBy(), ReportRules.reportProblems(r.getCurrent()).size()));
  }

  @GetMapping("/v1/admin/reports/{jobId}")
  public ResponseEntity<ReportView> get(@PathVariable String jobId, HttpServletRequest request) {
    requireView(Actor.from(request));
    ReportRecord r = load(jobId);
    if (r.getRevision() != null) return withEtag(HttpStatus.OK, r, null); // a correction is QA's own decision, with a note the customer reads
    InspectionJob job = jobs.findById(jobId).orElse(null);
    return withEtag(HttpStatus.OK, r, job == null ? null : jobService.correction(job, r.getCurrent()), job == null ? null : jobService.inspected(job));
  }

  @GetMapping("/v1/admin/reports/{jobId}/versions/{version}")
  public ReportRecord.Version version(@PathVariable String jobId, @PathVariable int version, HttpServletRequest request) {
    requireView(Actor.from(request));
    return reports.findById(jobId).flatMap(r -> r.getVersions().stream().filter(v -> v.version() == version).findFirst())
        .orElseThrow(() -> ApiProblem.notFound("Version " + version));
  }

  /** Start a draft from a submitted inspection: one finding per recorded issue, so nothing recorded is lost. */
  @PostMapping("/v1/admin/reports/{jobId}")
  @Transactional
  public ResponseEntity<ReportView> start(@PathVariable String jobId, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("reports.edit");
    InspectionJob job = jobs.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Job " + jobId));
    if (!EDITABLE.contains(job.getStatus())) throw conflict("A report can be started once the inspection is submitted.");
    if (reports.existsById(jobId)) throw conflict("A report draft already exists for this job.");
    ReportDraft draft = ReportRules.emptyDraft(jobId, job.getPropertyId(), job.getPropertyTitle(), job.getCity(), who(actor), now());
    // The inspection date in India, whatever offset the database returns.
    String inspectedOn = job.getScheduledAt() == null ? null : InspectorRules.istDate(job.getScheduledAt());
    draft = draft.withFindings(inspectedOn, findingsFor(job));
    List<DraftSystem> inspected = jobService.inspected(job);
    if (inspected != null) draft = draft.withSystems(inspected);
    ReportRecord saved = reports.saveAndFlush(new ReportRecord(draft));
    event("ReportDraftCreated", jobId, Map.of("jobId", jobId));
    AuditDetail.describe("Report draft started", "report", jobId, null, AuditDetail.fields("version", 1));
    return withEtag(HttpStatus.CREATED, saved, null);
  }

  @PutMapping("/v1/admin/reports/{jobId}")
  @Transactional
  public ResponseEntity<ReportView> save(@PathVariable String jobId, @Valid @RequestBody EditRequest body,
      @RequestHeader(value = "If-Match", required = false) String ifMatch, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("reports.edit");
    Matcher m = IF_MATCH.matcher(ifMatch == null ? "" : ifMatch.trim());
    if (!m.matches()) {
      throw new ApiProblem(HttpStatus.PRECONDITION_REQUIRED, "if-match-required", "If-Match header is required", "Send the ETag of the report you edited.");
    }
    ReportRecord stored = load(jobId);
    InspectionJob job = jobs.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Report for " + jobId));
    if (!(stored.getRevision() == null ? EDITABLE : ReportCorrection.CORRECTABLE).contains(job.getStatus())) throw conflict("This report is approved. To change it, report the mistake and have QA accept it.");
    if (Long.parseLong(m.group(1)) != stored.getRecordVersion() + 1) throw stale();
    ReportDraft current = stored.draft();
    Map<String, Object> before = AuditDetail.fields("version", current.version(), "openChecks", ReportRules.reportProblems(current).size());
    stored.save(current.withContent(body.inspectedOn() == null ? null : body.inspectedOn().toString(), body.decisionSignal(), body.summary(),
        body.nextSteps(), body.basis(), body.systems().stream().map(s -> new DraftSystem(s.system(), s.coverage(), s.note())).toList(),
        body.findings().stream().map(FindingBody::toDomain).toList(), stored.nextVersion(), now(), who(actor)));
    try {
      ReportRecord saved = reports.saveAndFlush(stored);
      event("ReportDraftSaved", jobId, Map.of("jobId", jobId, "version", saved.draft().version()));
      AuditDetail.describe("Report saved as version " + saved.draft().version(), "report", jobId, before,
          AuditDetail.fields("version", saved.draft().version(), "openChecks", ReportRules.reportProblems(saved.draft()).size()));
      return withEtag(HttpStatus.OK, saved, null);
    } catch (ObjectOptimisticLockingFailureException e) {
      throw stale();
    }
  }

  /** Open report checks for a job (empty = ready to approve). */
  public static List<String> readiness(ReportRecordRepository reports, String jobId, Function<ReportDraft, ReportRules.Correction> correction, List<DraftSystem> inspected) {
    return reports.findById(jobId).map(ReportRecord::getCurrent).map(r -> Stream.of(
        correction.apply(r) == null ? List.<String>of() : List.of(ReportRules.CORRECTION_PROBLEM), ReportRules.reportProblems(r),
        ReportRules.coverageProblems(r, inspected)).flatMap(List::stream).toList())
        .orElse(List.of("No report draft yet."));
  }

  /** Findings from the submitted inspection, or from QA items for jobs without an inspector draft (sample jobs). */
  private List<DraftFinding> findingsFor(InspectionJob job) {
    DraftRecord draft = drafts.findById(job.getId()).filter(d -> d.getBody().submittedAt() != null).orElse(null);
    if (draft != null && job.getChecklistId() != null) {
      var checklist = checklists.findById(job.getChecklistId()).map(ChecklistRecord::getBody);
      if (checklist.isPresent()) return ReportRules.findingsFromInspection(draft.getBody(), checklist.get().items());
    }
    return job.getQa().stream().filter(q -> !"COVERAGE".equals(q.findingId())).map(q -> new DraftFinding(q.findingId(), q.title(), "Structure",
        "", "", List.of("CRITICAL", "HIGH", "MEDIUM", "LOW").contains(q.severity()) ? q.severity() : "MEDIUM", "MEDIUM", "", "INSPECTOR_OBSERVED",
        false, null, null, null, "", "NOT_REQUIRED", null)).toList();
  }

  private ResponseEntity<ReportView> withEtag(HttpStatus status, ReportRecord r, ReportRules.Correction correction) {
    return withEtag(status, r, correction, null);
  }

  private ResponseEntity<ReportView> withEtag(HttpStatus status, ReportRecord r, ReportRules.Correction correction, List<DraftSystem> inspected) {
    boolean started = status == HttpStatus.CREATED;
    ReportCorrection.Revision revision = r.getRevision();
    ReportView view = new ReportView(r.draft(), Stream.concat(ReportRules.reportProblems(r.draft()).stream(), ReportRules.coverageProblems(r.draft(), inspected).stream()).toList(), inspected, correction,
        revision == null ? null : new RevisionView(revision.openedAt(), revision.openedBy(), r.getCurrent().version()),
        started ? null : r.getCorrections(), started ? null : r.getCorrected(),
        r.getVersions().stream().map(v -> new VersionInfo(v.version(), v.savedAt(), v.savedBy())).toList());
    return ResponseEntity.status(status).eTag("\"" + (r.getRecordVersion() + 1) + "\"").body(view);
  }

  private void event(String type, String jobId, Map<String, Object> payload) {
    try {
      outbox.save(new OutboxEvent(type, jobId, mapper.writeValueAsString(payload)));
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }

  private static void requireView(Actor actor) {
    actor.requireAny("jobs.view", "reports.edit");
  }

  private ReportRecord load(String jobId) {
    return reports.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Report for " + jobId));
  }

  private static String who(Actor actor) {
    return actor.name().isEmpty() ? actor.id() : actor.name();
  }

  private static String now() {
    return OffsetDateTime.now().toString();
  }

  private static ApiProblem conflict(String detail) {
    return new ApiProblem(HttpStatus.CONFLICT, "conflict", "Not allowed in the current state", detail);
  }

  private static ApiProblem stale() {
    return new ApiProblem(HttpStatus.PRECONDITION_FAILED, "stale", "Someone else saved this report", "Reload to see their changes before saving.");
  }
}
