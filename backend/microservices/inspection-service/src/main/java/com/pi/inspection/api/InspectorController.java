package com.pi.inspection.api;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.InspectorProfile;
import com.pi.inspection.domain.InspectorProfileRepository;
import com.pi.inspection.domain.InspectorRules;
import com.pi.inspection.domain.JobState;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Inspectors (SSOT 140.4, 140.8): profiles, cities, leave, capacity, workload. Same API as the monolith's inspectors module. */
@RestController
public class InspectorController {
  private static final Pattern IF_MATCH = Pattern.compile("^\"?(\\d+)\"?$");
  private final InspectorProfileRepository inspectors;
  private final InspectionJobRepository jobs;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public InspectorController(InspectorProfileRepository inspectors, InspectionJobRepository jobs, OutboxRepository outbox, ObjectMapper mapper) {
    this.inspectors = inspectors;
    this.jobs = jobs;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  /** evidence-service and others keep which Keycloak user is which inspector (backend/contracts/events/README.md). */
  private void changed(InspectorProfile p) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("inspectorId", p.getId());
    payload.put("userId", p.getUserId());
    payload.put("active", p.isActive());
    try {
      outbox.save(new OutboxEvent("InspectorChanged", p.getId(), mapper.writeValueAsString(payload)));
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }

  /** A profile as the API returns it: the fields, the version for If-Match (from 1, as in the monolith), and when read the workload. */
  public record InspectorView(String id, String name, List<String> cities, List<String> qualifications, boolean active, String userId,
      List<InspectorProfile.Unavailability> unavailable, int dailyCapacity, long version, InspectorRules.Workload workload) {
    static InspectorView of(InspectorProfile p, List<JobState> jobs) {
      return new InspectorView(p.getId(), p.getName(), p.getCities(), p.getQualifications(), p.isActive(), p.getUserId(), p.getUnavailable(),
          p.getDailyCapacity(), p.getVersion() + 1, jobs == null ? null : InspectorRules.workload(p.getId(), jobs));
    }
  }

  @GetMapping("/v1/admin/inspectors")
  public List<InspectorView> list(HttpServletRequest request) {
    requireView(Actor.from(request));
    List<JobState> all = states();
    return inspectors.findAllByOrderByIdAsc().stream().map(p -> InspectorView.of(p, all)).toList();
  }

  @GetMapping("/v1/admin/inspectors/{id}")
  public InspectorView get(@PathVariable String id, HttpServletRequest request) {
    requireView(Actor.from(request));
    return InspectorView.of(find(id), states());
  }

  @PostMapping("/v1/admin/inspectors")
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public InspectorView create(@Valid @RequestBody InspectorRequest body, HttpServletRequest request) {
    Actor.from(request).require("inspectors.manage");
    if (body.id() == null) {
      throw new ApiProblem(HttpStatus.BAD_REQUEST, "validation", "Request is not valid", "One or more fields are invalid.",
          List.of(new ApiProblem.FieldError("id", "required", "INS- and a number")));
    }
    if (inspectors.existsById(body.id())) throw new ApiProblem(HttpStatus.CONFLICT, "conflict", "Not allowed in the current state", "Inspector " + body.id() + " already exists.");
    InspectorProfile saved = inspectors.saveAndFlush(new InspectorProfile(body.id(), body.name().trim(), body.trimmedCities(),
        body.trimmedQualifications(), body.active(), blankToNull(body.userId()), body.leave(), body.dailyCapacity()));
    changed(saved);
    AuditDetail.describe("Inspector added", "inspector", saved.getId(), null, snapshot(saved));
    return InspectorView.of(saved, null);
  }

  /** The profile as the audit log keeps it (the monolith stores the whole profile). */
  private static java.util.Map<String, Object> snapshot(InspectorProfile p) {
    return AuditDetail.fields("id", p.getId(), "name", p.getName(), "cities", java.util.List.copyOf(p.getCities()),
        "qualifications", java.util.List.copyOf(p.getQualifications()), "active", p.isActive(), "userId", p.getUserId(),
        "unavailable", java.util.List.copyOf(p.getUnavailable()), "dailyCapacity", p.getDailyCapacity());
  }

  @PutMapping("/v1/admin/inspectors/{id}")
  @Transactional
  public InspectorView update(@PathVariable String id, @Valid @RequestBody InspectorRequest body,
      @RequestHeader(value = "If-Match", required = false) String ifMatch, HttpServletRequest request) {
    Actor.from(request).require("inspectors.manage");
    InspectorProfile profile = find(id);
    Matcher m = IF_MATCH.matcher(ifMatch == null ? "" : ifMatch.trim());
    if (!m.matches()) throw new ApiProblem(HttpStatus.PRECONDITION_REQUIRED, "if-match-required", "If-Match header is required", null);
    if (Long.parseLong(m.group(1)) != profile.getVersion() + 1) throw staleVersion();
    java.util.Map<String, Object> before = snapshot(profile);
    profile.update(body.name().trim(), body.trimmedCities(), body.trimmedQualifications(), body.active(), blankToNull(body.userId()),
        body.leave(), body.dailyCapacity());
    try {
      InspectorProfile saved = inspectors.saveAndFlush(profile);
      changed(saved);
      AuditDetail.describe("Inspector updated", "inspector", id, before, snapshot(saved));
      return InspectorView.of(saved, null);
    } catch (ObjectOptimisticLockingFailureException e) {
      throw staleVersion();
    }
  }

  private static void requireView(Actor actor) {
    actor.requireAny("inspectors.view", "jobs.schedule");
  }

  private InspectorProfile find(String id) {
    return inspectors.findById(id).orElseThrow(() -> ApiProblem.notFound("Inspector " + id));
  }

  private List<JobState> states() {
    return jobs.findAll().stream().map(InspectionJob::state).toList();
  }

  private static ApiProblem staleVersion() {
    return new ApiProblem(HttpStatus.CONFLICT, "conflict", "Not allowed in the current state", "This record was changed by someone else. Reload and try again.");
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }
}
