package com.pi.inspection.api;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import com.pi.inspection.domain.ChecklistRules;
import com.pi.inspection.domain.DraftRecord;
import com.pi.inspection.domain.DraftRecordRepository;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.PublishRules;
import com.pi.inspection.domain.ReportCorrection;
import com.pi.inspection.domain.ReportDraft;
import com.pi.inspection.domain.ReportRecord;
import com.pi.inspection.domain.ReportRecordRepository;
import com.pi.inspection.domain.ReportRules;
import com.pi.inspection.readmodel.EvidenceViewRepository;
import com.pi.inspection.readmodel.PropertyView;
import com.pi.inspection.readmodel.PropertyViewRepository;
import com.pi.inspection.readmodel.SampleChecklist;
import com.pi.inspection.domain.InspectorProfile;
import com.pi.inspection.domain.InspectorProfileRepository;
import com.pi.inspection.domain.InspectorRules;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.domain.Workflow;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class JobService {
  private static final java.time.format.DateTimeFormatter ISO = AnalyticsPartController.ISO_UTC;
  private final InspectionJobRepository jobs;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  private final InspectorProfileRepository inspectors;
  private final PropertyViewRepository properties;
  private final ChecklistRecordRepository checklists;
  private final ReportRecordRepository reports;
  private final EvidenceViewRepository evidence;

  public JobService(InspectionJobRepository jobs, InspectorProfileRepository inspectors, PropertyViewRepository properties,
      ChecklistRecordRepository checklists, ReportRecordRepository reports, EvidenceViewRepository evidence, OutboxRepository outbox,
      ObjectMapper mapper) {
    this.reports = reports;
    this.evidence = evidence;
    this.jobs = jobs;
    this.inspectors = inspectors;
    this.properties = properties;
    this.checklists = checklists;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  /** One page, by id. An unknown status has no jobs. */
  public List<InspectionJob> list(String status, Paging page) {
    if (status == null) return jobs.findByIdGreaterThanOrderByIdAsc(page.after(), page.limit());
    return Arrays.stream(JobStatus.values()).filter(s -> s.name().equals(status)).findFirst()
        .map(s -> jobs.findByStatusAndIdGreaterThanOrderByIdAsc(s, page.after(), page.limit())).orElse(List.of());
  }

  /** The staff screens' list: every open job and refund, and what finished in the last 90 days (RECENT_DAYS). */
  public List<InspectionJob> current() {
    return jobs.current(List.of(JobStatus.DELIVERED, JobStatus.CANCELLED), PaymentStatus.REFUND_PENDING, OffsetDateTime.now().minusDays(90));
  }

  public InspectionJob get(String id) {
    return jobs.findById(id).orElseThrow(() -> ApiProblem.notFound("Job " + id));
  }

  /** Applies the action and records its event in the same transaction (outbox). */
  @Transactional
  public InspectionJob apply(String id, JobAction action, String actor) {
    InspectionJob job = get(id);
    if (action instanceof JobAction.Schedule schedule) checkSchedule(job, schedule);
    if (action instanceof JobAction.Approve) {
      // SSOT 140.4: a report is approved only when its draft passes every readiness check.
      List<String> problems = ReportController.readiness(reports, id, r -> correction(job, r), inspected(job));
      if (!problems.isEmpty()) {
        throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "report-not-ready", "Report is not ready to approve", problems.size() + " check(s) open.",
            problems.stream().map(m -> new ApiProblem.FieldError("report", "not-ready", m)).toList());
      }
    }
    Workflow.Result result = Workflow.apply(job.state(), action, actor, OffsetDateTime.now());
    if (result instanceof Workflow.Fail fail) throw new WorkflowConflict(fail.reason());
    Workflow.Ok ok = (Workflow.Ok) result;
    // Before DELIVER changes anything: build what the customer will see (fails if there is no report or property).
    Map<String, Object> published = action instanceof JobAction.Deliver && !SampleChecklist.SAMPLE_PROPERTY_ID.equals(job.getPropertyId())
        ? publication(job) : null;
    job.apply(ok.job());
    if (action instanceof JobAction.Schedule) job.pinForInspection(addressFor(job), currentChecklistId());
    outbox.save(new OutboxEvent(ok.eventType(), id, json(eventPayload(job))));
    if (published != null) outbox.save(new OutboxEvent("ReportPublished", id, json(published)));
    return jobs.save(job);
  }

  private Map<String, Object> publication(InspectionJob job) {
    ReportRecord report = reports.findById(job.getId()).orElseThrow(() -> new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "no-report",
        "No approved report to deliver", "Write and approve the report first."));
    Map<String, Object> published = publication(job, report);
    if (report.isCorrectionWaiting()) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "correction-waiting", "A mistake was reported in this report", "QA decides on it and finishes the correction first.");
    }
    return published;
  }

  /**
   * The customer's workspace for this job's property, published as ReportPublished for property-service to store
   * (it keeps the public sample as it is). Same inputs as buildWorkspace in the monolith.
   */
  Map<String, Object> publication(InspectionJob job, ReportRecord report) {
    PropertyView property = properties.findById(job.getPropertyId()).orElseThrow(() -> new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT,
        "no-property", "The property record is missing", null));
    // Only what the submitted inspection lists: a photo the inspector removed may show a person or a private paper.
    java.util.Set<String> listed = drafts == null ? null : drafts.findById(job.getId())
        .map(d -> d.getBody().results().values().stream().flatMap(r -> r.photoEvidenceIds().stream()).collect(java.util.stream.Collectors.toSet())).orElse(null);
    List<PublishRules.StoredEvidence> stored = evidence.findByJobIdOrderByStoredAtAscIdAsc(job.getId()).stream()
        .filter(e -> listed == null || listed.contains(e.getId()))
        .map(e -> new PublishRules.StoredEvidence(e.getId(), e.getChecklistItemId(), e.getFileName(), e.getStoredAt(), e.getCreatedBy(), e.getContentType())).toList();
    // Corrected after delivery: the report keeps its date of issue. Corrected before it: the customer never saw the other one.
    OffsetDateTime delivered = deliveredAt(job);
    String issued = ISO.format(delivered == null ? OffsetDateTime.now() : delivered);
    List<ReportCorrection.Corrected> since = delivered == null ? List.of() : report.getCorrected().stream().filter(c -> c.at().compareTo(issued) > 0).toList();
    var workspace = PublishRules.publishWorkspace(report.getCurrent(),
        new PublishRules.PropertySummary(property.getId(), property.getTitle(), property.getLocation(), property.getType()), stored,
        issued, job.getInspectorId() == null ? "Inspector" : job.getInspectorId(), since);
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("propertyId", job.getPropertyId());
    payload.put("jobId", job.getId());
    payload.put("reportVersion", report.getCurrent().version());
    payload.put("workspace", workspace);
    return payload;
  }

  /** The customer gets the corrected report in place of the one they have. */
  void publishCorrected(InspectionJob job, ReportRecord report) {
    outbox.save(new OutboxEvent("ReportPublished", job.getId(), json(publication(job, report))));
  }

  /** When the customer got this job's report; null when they have not. */
  static OffsetDateTime deliveredAt(InspectionJob job) {
    return job.getAudit().stream().filter(a -> a.action().equals("Report delivered to customer")).reduce((first, second) -> second)
        .map(JobState.AuditEntry::at).orElse(null);
  }

  /** The job whose report the customer sees: a property inspected twice shows the later one. The sample shows none. */
  Optional<InspectionJob> shown(String propertyId) {
    if (SampleChecklist.SAMPLE_PROPERTY_ID.equals(propertyId)) return Optional.empty();
    return jobs.findByPropertyIdAndStatusIn(propertyId, List.of(JobStatus.DELIVERED)).stream().filter(j -> deliveredAt(j) != null)
        .max(Comparator.comparing(j -> deliveredAt(j).toInstant()));
  }

  /** SSOT 140.4: a known, active inspector who covers the city, is not on leave and has capacity that day (IST). */
  private void checkSchedule(InspectionJob job, JobAction.Schedule schedule) {
    InspectorProfile inspector = inspectors.findById(schedule.inspectorId()).orElseThrow(() -> new ApiProblem(
        HttpStatus.UNPROCESSABLE_CONTENT, "unknown-inspector", "Unknown inspector", "No inspector " + schedule.inspectorId() + "."));
    List<String> problems = InspectorRules.schedulingProblems(inspector, job.getId(), job.getCity(), schedule.scheduledAt(),
        jobs.findAll().stream().map(InspectionJob::state).toList());
    if (!problems.isEmpty()) throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "cannot-schedule", "Inspector cannot take this slot", problems.get(0),
        problems.stream().map(m -> new ApiProblem.FieldError("inspectorId", "unavailable", m)).toList());
  }

  /** How a corrected inspection differs from a report written before it, or null when the report is up to date. */
  public ReportRules.Correction correction(InspectionJob job, ReportDraft report) {
    if (drafts == null || job.getChecklistId() == null) return null;
    return drafts.findById(job.getId()).map(DraftRecord::getBody)
        .flatMap(d -> checklists.findById(job.getChecklistId()).map(c -> ReportRules.correction(report, d, c.getBody().items()))).orElse(null);
  }

  /** Coverage as the inspector recorded it, or null without a submitted inspection. */
  public List<ReportDraft.DraftSystem> inspected(InspectionJob job) {
    if (drafts == null || job.getChecklistId() == null) return null;
    return drafts.findById(job.getId()).map(DraftRecord::getBody).filter(d -> d.submittedAt() != null)
        .flatMap(d -> checklists.findById(job.getChecklistId()).map(c -> ReportRules.coverageFromInspection(d, c.getBody().items()))).orElse(null);
  }

  private DraftRecordRepository drafts;

  /** The inspectors' drafts; set by Spring, absent in older unit tests. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setDrafts(DraftRecordRepository drafts) {
    this.drafts = drafts;
  }

  /** The property's address (from PropertyCreated), else the city. */
  private String addressFor(InspectionJob job) {
    return properties.findById(job.getPropertyId()).map(PropertyView::getAddress).orElse(job.getCity());
  }

  /** The published residential checklist, else the sample v0. */
  private String currentChecklistId() {
    return ChecklistRules.publishedVersion(checklists.findAll().stream().map(ChecklistRecord::getBody).toList(), "RES")
        .map(Checklist::id).orElse(SampleChecklist.ID);
  }

  /** The signed-in user is the inspector assigned to this job (SSOT 140.3). */
  public boolean isAssignedTo(String jobId, String actorId) {
    String inspectorId = jobs.findById(jobId).map(InspectionJob::getInspectorId).orElse(null);
    return inspectorId != null && inspectors.findById(inspectorId).map(p -> p.isUser(actorId)).orElse(false);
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
    payload.put("inspectorId", job.getInspectorId());
    payload.put("product", job.getProduct());
    payload.put("priceInr", job.getPriceInr());
    payload.put("listPriceInr", job.getListPriceInr());
    payload.put("discountInr", job.getDiscountInr());
    payload.put("offer", job.getOfferLabel());
    payload.put("status", job.getStatus().name());
    payload.put("payment", job.getPayment().name());
    payload.put("requestedAt", job.getRequestedAt().toString());
    payload.put("scheduledAt", job.getScheduledAt() == null ? null : job.getScheduledAt().toString());
    return payload;
  }

  private String json(Map<String, Object> payload) {
    try {
      return mapper.writeValueAsString(payload);
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }

  public static class WorkflowConflict extends RuntimeException {
    public WorkflowConflict(String reason) {
      super(reason);
    }
  }
}
