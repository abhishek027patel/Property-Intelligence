package com.pi.property.api;

import com.pi.property.audit.AuditDetail;
import com.pi.property.decision.DecisionService;
import com.pi.property.domain.Property;
import com.pi.property.readmodel.Workspace;
import com.pi.property.report.ReportDocument;
import com.pi.property.report.ReportPdf;
import com.pi.property.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Property context API. The caller comes from the gateway (X-Actor-*). Customers see only properties they created, staff
 * who can view jobs see all, and the sample workspace is public — the same rule as the monolith (canSeeProperty).
 * Anything a caller may not see is a 404, so property ids cannot be probed.
 */
@RestController
public class PropertyController {
  private final PropertyService service;
  private final DecisionService decisions;
  private final ObjectMapper mapper = new ObjectMapper();

  public PropertyController(PropertyService service, DecisionService decisions) {
    this.decisions = decisions;
    this.service = service;
  }

  @PostMapping("/v1/properties")
  public ResponseEntity<PropertyResponse> create(@Valid @RequestBody IntakeRequest request, HttpServletRequest http) {
    Actor actor = Actor.from(http);
    if (!actor.is("customer") && !actor.is("operations") && !actor.is("platform_admin")) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not allowed for this role");
    }
    Property property = service.create(request, actor);
    AuditDetail.describe("Property added", "property", property.getId(), null, null);
    return ResponseEntity.created(URI.create("/v1/properties/" + property.getId() + "/workspace")).body(PropertyResponse.from(property));
  }

  @GetMapping("/v1/me/properties")
  public List<CustomerViews.MyProperty> mine(HttpServletRequest http) {
    return service.mine(Actor.from(http).requireRole("customer").id());
  }

  @GetMapping("/v1/properties/{id}")
  public CustomerViews.PropertyDetail get(@PathVariable String id, HttpServletRequest http) {
    Actor actor = Actor.from(http);
    return service.find(id).filter(p -> canSee(actor, p))
        .map(service::detail)
        .orElseThrow(() -> notFound("Property " + id));
  }

  @GetMapping(value = "/v1/properties/{id}/workspace", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<String> workspace(@PathVariable String id, HttpServletRequest http) {
    Actor actor = Actor.from(http);
    Workspace w = visible(id, actor).orElseThrow(() -> notFound("Report for " + id));
    if (w.isSample() || service.find(id).filter(p -> p.getCreatedBy().equals(actor.id())).isEmpty()) return ResponseEntity.ok(service.workspaceBody(w));
    // The buyer's own figures fill the cost view, for them only: staff never see the price, loan or comparable sales.
    ObjectNode live = service.current(w);
    ResponseEntity.BodyBuilder answer = ResponseEntity.ok();
    if (decisions.fillCosts(id, live)) answer.header("Cache-Control", "private, no-store");
    return answer.body(mapper.writeValueAsString(live));
  }

  /** The published report as a PDF, for whoever may see the report. Made on request; nothing is stored. */
  @GetMapping(value = "/v1/properties/{id}/report.pdf")
  public ResponseEntity<byte[]> pdf(@PathVariable String id, HttpServletRequest http) {
    ReportDocument doc = visible(id, Actor.from(http)).map(w -> ReportDocument.of(mapper.readTree(w.getBody()), Instant.now()))
        .orElseThrow(() -> notFound("Report for " + id));
    return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).header("Content-Disposition", "attachment; filename=\"" + doc.fileName() + "\"")
        .header("Cache-Control", "private, no-store").body(ReportPdf.render(doc));
  }

  private Optional<Workspace> visible(String id, Actor actor) {
    return service.workspace(id).filter(w -> w.isSample() || service.find(id).filter(p -> canSee(actor, p)).isPresent());
  }

  static boolean canSee(Actor actor, Property property) {
    return actor.can("jobs.view") || property.getCreatedBy().equals(actor.id());
  }

  private static ApiProblem notFound(String what) {
    return ApiProblem.notFound(what);
  }
}
