package com.pi.inspection.api;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.ReportCorrection;
import com.pi.inspection.domain.ReportRecord;
import com.pi.inspection.domain.ReportRecordRepository;
import com.pi.inspection.domain.ReportRules;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import com.pi.inspection.readmodel.PropertyViewRepository;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import org.springframework.data.domain.Limit;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.ObjectMapper;

/**
 * Correcting an approved report: the customer or staff report a mistake, QA decides and publishes the corrected version.
 * Staff with jobs.view see every request; only reports.approve decides. The customer's two addresses are answered here as
 * well, because the requests are kept with the report.
 */
@RestController
public class ReportCorrectionController {
  private final ReportRecordRepository reports;
  private final InspectionJobRepository jobs;
  private final PropertyViewRepository properties;
  private final OutboxRepository outbox;
  private final JobService jobService;
  private final ObjectMapper mapper;

  public ReportCorrectionController(ReportRecordRepository reports, InspectionJobRepository jobs, PropertyViewRepository properties,
      OutboxRepository outbox, JobService jobService, ObjectMapper mapper) {
    this.reports = reports;
    this.jobs = jobs;
    this.properties = properties;
    this.outbox = outbox;
    this.jobService = jobService;
    this.mapper = mapper;
  }

  public record Request(@NotNull @Size(max = 80) String about, @NotNull @Size(max = 2000) String wrong, @NotNull @Size(max = 2000) String suggestion) {}

  public record DecisionBody(@NotNull @Pattern(regexp = "ACCEPTED|REJECTED") String decision, @Size(max = 1000) String note) {
    public DecisionBody {
      if (note == null) note = "";
    }
  }

  public record PublishBody(@NotNull @Size(max = 1000) String note) {}

  public record Published(int version, boolean delivered) {}

  /* ---------- Staff ---------- */

  @GetMapping("/v1/admin/report-corrections")
  public List<ReportCorrection> list(@RequestParam(required = false) String state, HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    boolean waiting = "waiting".equals(state);
    List<ReportRecord> rows = waiting ? reports.findByCorrectionWaitingTrue() : reports.findByLastCorrectionAtNotNullOrderByLastCorrectionAtDesc(Limit.of(100));
    return rows.stream().flatMap(r -> r.getCorrections().stream()).filter(c -> !waiting || c.waiting())
        .sorted(Comparator.comparing(ReportCorrection::at).reversed()).toList();
  }

  @PostMapping("/v1/admin/reports/{jobId}/corrections")
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public ReportCorrection report(@PathVariable String jobId, @Valid @RequestBody Request body, HttpServletRequest request) {
    return add(Actor.from(request).require("jobs.view"), jobId, body, "STAFF");
  }

  @PostMapping("/v1/admin/reports/{jobId}/corrections/{correctionId}/decision")
  @Transactional
  public ReportCorrection decide(@PathVariable String jobId, @PathVariable String correctionId, @Valid @RequestBody DecisionBody body, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("reports.approve");
    job(jobId);
    ReportRecord report = report(jobId);
    ReportCorrection found = report.getCorrections().stream().filter(c -> c.id().equals(correctionId)).findFirst()
        .orElseThrow(() -> ApiProblem.notFound("Correction " + correctionId));
    String problem = found.decisionProblem(body.decision(), body.note());
    if (problem != null) throw found.waiting() && body.decision().equals("REJECTED") ? invalid(List.of(problem)) : ApiProblem.conflict(problem);
    String at = now(), note = body.note().isBlank() ? null : body.note().strip();
    ReportCorrection decided = found.decided(body.decision(), at, actor.name(), note);
    report.setCorrections(report.getCorrections().stream().map(c -> c.id().equals(correctionId) ? decided : c).toList());
    report.correcting(at, actor.name());
    reports.save(report);
    // The customer hears about a rejection of what they reported; an accepted one ends with the corrected report.
    boolean tell = body.decision().equals("REJECTED") && found.from().equals("CUSTOMER");
    event(tell ? "ReportCorrectionDeclined" : "ReportCorrectionDecided", jobId, AuditDetail.fields("jobId", jobId, "correctionId", correctionId, "decision", body.decision()));
    AuditDetail.describe("Report correction " + body.decision().toLowerCase(Locale.ROOT), "report", jobId,
        AuditDetail.fields("correctionId", correctionId, "status", found.status()), AuditDetail.fields("status", body.decision(), "note", note));
    return decided;
  }

  /** QA approves the corrected copy: it becomes the report, the customer sees it with a note, the old version is kept. */
  @PostMapping("/v1/admin/reports/{jobId}/corrected")
  @Transactional
  public Published publish(@PathVariable String jobId, @Valid @RequestBody PublishBody body, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("reports.approve");
    InspectionJob job = job(jobId);
    ReportRecord report = report(jobId);
    if (report.getRevision() == null) throw ApiProblem.conflict("No correction is being made to this report.");
    List<String> problems = Stream.concat(ReportCorrection.publishProblems(report.getCurrent(), report.draft(), body.note()).stream(),
        ReportRules.reportProblems(report.draft()).stream()).toList();
    if (!problems.isEmpty()) throw invalid(problems);
    // Not delivered yet: the customer has seen nothing, and gets the corrected report as the first one.
    boolean delivered = job.getStatus() == JobStatus.DELIVERED;
    if (delivered) requireShown(job);
    ReportCorrection.Corrected done = report.publishCorrected(now(), body.note().strip(), actor.name());
    reports.save(report);
    event(delivered ? "ReportCorrected" : "ReportCorrectionDecided", jobId, AuditDetail.fields("jobId", jobId, "version", done.version()));
    if (delivered) jobService.publishCorrected(job, report);
    AuditDetail.describe("Corrected report published as version " + done.version(), "report", jobId, AuditDetail.fields("version", done.replaced()),
        AuditDetail.fields("version", done.version(), "note", done.text()));
    return new Published(done.version(), delivered);
  }

  /* ---------- Customer ---------- */

  @GetMapping("/v1/properties/{propertyId}/report/corrections")
  public List<ReportCorrection.Own> own(@PathVariable String propertyId, HttpServletRequest request) {
    Actor actor = Actor.from(request).requireRole("customer");
    return report(ownReport(actor, propertyId)).getCorrections().reversed().stream().filter(c -> c.reportedBy(actor.id())).map(ReportCorrection::own).toList();
  }

  @PostMapping("/v1/properties/{propertyId}/report/corrections")
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public ReportCorrection.Own ask(@PathVariable String propertyId, @Valid @RequestBody Request body, HttpServletRequest request) {
    Actor actor = Actor.from(request).requireRole("customer");
    return add(actor, ownReport(actor, propertyId), body, "CUSTOMER").own();
  }

  private String ownReport(Actor actor, String propertyId) {
    properties.findById(propertyId).filter(p -> p.getCreatedBy().equals(actor.id())).orElseThrow(() -> ApiProblem.notFound("Property " + propertyId));
    return jobService.shown(propertyId).map(InspectionJob::getId).orElseThrow(() -> new ApiProblem(HttpStatus.CONFLICT, "no-report-yet", "No report yet",
        "A mistake can be reported once the report is delivered."));
  }

  private ReportCorrection add(Actor actor, String jobId, Request body, String from) {
    ReportRecord report = report(jobId);
    InspectionJob job = job(jobId);
    if (!ReportCorrection.CORRECTABLE.contains(job.getStatus())) throw ApiProblem.conflict("This report is not approved yet: QA can still edit it.");
    if (job.getStatus() == JobStatus.DELIVERED) requireShown(job);
    var findings = report.getCurrent().findings();
    List<String> problems = ReportCorrection.problems(body.about(), body.wrong(), body.suggestion(), findings, report.getCorrections().stream().filter(ReportCorrection::waiting).count());
    if (!problems.isEmpty()) throw invalid(problems);
    ReportCorrection c = new ReportCorrection("RC-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT), jobId, job.getPropertyTitle(), now(), from,
        actor.id(), actor.name(), body.about(), ReportCorrection.choices(findings).get(body.about()), body.wrong().strip(), body.suggestion().strip(), "OPEN", null, null, null, null);
    List<ReportCorrection> all = new ArrayList<>(report.getCorrections());
    all.add(c);
    report.setCorrections(all);
    reports.save(report);
    event("ReportCorrectionRequested", jobId, AuditDetail.fields("jobId", jobId, "correctionId", c.id(), "from", from));
    AuditDetail.describe("Mistake in a report reported", "report", jobId, null, AuditDetail.fields("correctionId", c.id(), "about", c.about(), "from", from));
    return c;
  }

  /** A later inspection's report has taken this one's place: correcting the old one would hide the new one. */
  private void requireShown(InspectionJob job) {
    if (jobService.shown(job.getPropertyId()).filter(j -> j.getId().equals(job.getId())).isEmpty()) {
      throw ApiProblem.conflict("The customer no longer sees this report: a newer one has replaced it.");
    }
  }

  private ReportRecord report(String jobId) {
    return reports.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Report for " + jobId));
  }

  private InspectionJob job(String jobId) {
    return jobs.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Report for " + jobId));
  }

  /** Ids and decisions only: what people wrote stays with the report. */
  private void event(String type, String jobId, Map<String, Object> payload) {
    outbox.save(new OutboxEvent(type, jobId, mapper.writeValueAsString(payload)));
  }

  private static String now() {
    return AnalyticsPartController.ISO_UTC.format(Instant.now());
  }

  private static ApiProblem invalid(List<String> problems) {
    return new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "invalid-correction", "The request is not complete", String.join(" ", problems),
        problems.stream().map(p -> new ApiProblem.FieldError("correction", "invalid", p)).toList());
  }
}
