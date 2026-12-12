package com.pi.inspection.api;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.InspectorProfile;
import com.pi.inspection.domain.InspectorProfileRepository;
import com.pi.inspection.domain.MetricsRules;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Operations dashboard numbers (jobs.view). */
@RestController
public class MetricsController {
  private final InspectionJobRepository jobs;
  private final InspectorProfileRepository inspectors;

  public MetricsController(InspectionJobRepository jobs, InspectorProfileRepository inspectors) {
    this.jobs = jobs;
    this.inspectors = inspectors;
  }

  @GetMapping("/v1/admin/metrics")
  public ObjectNode metrics(HttpServletRequest request) {
    Actor.from(request).require("jobs.view");
    return MetricsRules.dashboardMetrics(jobs.findAllByOrderByRequestedAtDesc().stream().map(MetricsRules.Job::of).toList(),
        inspectors.findAllByOrderByIdAsc().stream().map(InspectorProfile::getId).toList());
  }
}
