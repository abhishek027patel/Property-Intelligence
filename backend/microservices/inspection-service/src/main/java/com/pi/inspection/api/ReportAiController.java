package com.pi.inspection.api;

import com.pi.inspection.ai.AiHelp;
import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import com.pi.inspection.domain.DraftRecord;
import com.pi.inspection.domain.DraftRecordRepository;
import com.pi.inspection.domain.InspectionDraft;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.ReportDraft;
import com.pi.inspection.domain.ReportRecordRepository;
import com.pi.inspection.security.Actor;
import com.pi.inspection.security.InternalToken;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * AI wording for a report (SSOT 84), as in the monolith's report-draft.ts. The suggestion goes back to the editor and is not
 * stored: the reviewer applies it field by field and saves as always, so the report is always a person's decision. No
 * transaction here: the model may take a minute, and a database connection must not wait for it.
 */
@RestController
public class ReportAiController {
  private final ReportRecordRepository reports;
  private final InspectionJobRepository jobs;
  private final ChecklistRecordRepository checklists;
  private final DraftRecordRepository drafts;
  private final AiHelp ai;
  private final InternalToken token;

  public ReportAiController(ReportRecordRepository reports, InspectionJobRepository jobs, ChecklistRecordRepository checklists, DraftRecordRepository drafts,
      AiHelp ai, InternalToken token) {
    this.reports = reports;
    this.jobs = jobs;
    this.checklists = checklists;
    this.drafts = drafts;
    this.ai = ai;
    this.token = token;
  }

  public record Suggestion(int basedOnVersion, JsonNode suggestion) {}

  @PostMapping("/v1/admin/reports/{jobId}/ai-draft")
  public Suggestion draft(@PathVariable String jobId, HttpServletRequest request) {
    Actor.from(request).require("reports.edit");
    ai.requireReleased("report-draft");
    ReportDraft draft = reports.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Report for " + jobId)).getCurrent();
    InspectionJob job = jobs.findById(jobId).orElseThrow(() -> ApiProblem.notFound("Report for " + jobId));
    if (!ReportController.EDITABLE.contains(job.getStatus())) throw ApiProblem.conflict("This report is approved or the job is closed.");
    ObjectNode suggestion = (ObjectNode) ai.ask("report-draft", Map.of("draft", draft));
    suggestion.put("createdAt", AnalyticsPartController.ISO_UTC.format(Instant.now()));
    AuditDetail.describe("AI report draft prepared", "report", jobId, null, AuditDetail.fields("basedOnVersion", draft.version(),
        "findings", suggestion.path("findings").size(), "model", suggestion.path("model").asString(""), "promptVersion", suggestion.path("promptVersion").asString("")));
    return new Suggestion(draft.version(), suggestion);
  }

  public record PhotoItem(String label, String category, String observation) {}

  /** For evidence-service: what a photo should show, by the checklist item it is filed under. */
  @GetMapping("/internal/jobs/{jobId}/checklist-items/{itemId}")
  public PhotoItem item(@PathVariable String jobId, @PathVariable String itemId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    Checklist.Item item = jobs.findById(jobId).map(InspectionJob::getChecklistId).flatMap(checklists::findById).map(ChecklistRecord::getBody)
        .flatMap(c -> c.items().stream().filter(i -> i.id().equals(itemId)).findFirst()).orElseThrow(() -> ApiProblem.notFound("Checklist item " + itemId));
    InspectionDraft.ItemResult seen = drafts.findById(jobId).map(DraftRecord::getBody).map(d -> d.results().get(itemId)).orElse(null);
    return new PhotoItem(item.label(), item.category(), seen == null ? "" : seen.observation());
  }
}
