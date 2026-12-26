package com.pi.inspection.api;

import com.pi.inspection.domain.DraftRecord;
import com.pi.inspection.domain.DraftRecordRepository;
import com.pi.inspection.domain.InspectionDraft;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.security.InternalToken;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * The room sizes the inspector measured, for the Design Studio (design-service, ADR-006): from the latest delivered
 * inspection that has any. Nothing from an inspection leaves before QA approved its report.
 */
@RestController
public class DesignSourceController {
  private final InspectionJobRepository jobs;
  private final DraftRecordRepository drafts;
  private final InternalToken token;

  public DesignSourceController(InspectionJobRepository jobs, DraftRecordRepository drafts, InternalToken token) {
    this.jobs = jobs;
    this.drafts = drafts;
    this.token = token;
  }

  @GetMapping("/internal/properties/{propertyId}/rooms")
  public Map<String, List<InspectionDraft.Room>> rooms(@PathVariable String propertyId, @RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    Comparator<InspectionJob> latest = Comparator.comparing((InspectionJob j) -> visit(j).toInstant()).reversed();
    return Map.of("rooms", jobs.findByPropertyIdAndStatusIn(propertyId, List.of(JobStatus.DELIVERED)).stream().sorted(latest)
        .flatMap(j -> drafts.findById(j.getId()).stream()).map(DraftRecord::getBody).filter(d -> d.submittedAt() != null && !d.rooms().isEmpty())
        .findFirst().map(InspectionDraft::rooms).orElse(List.of()));
  }

  private static OffsetDateTime visit(InspectionJob j) {
    return j.getScheduledAt() != null ? j.getScheduledAt() : j.getRequestedAt();
  }
}
