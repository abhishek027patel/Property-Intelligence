package com.pi.property.decision;

import com.pi.property.api.ApiProblem;
import com.pi.property.api.PropertyService;
import com.pi.property.audit.AuditDetail;
import com.pi.property.passport.Times;
import com.pi.property.readmodel.Workspace;
import com.pi.property.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.stream.IntStream;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The decision view (SSOT 11, 15, 16) for the owner of the property and nobody else. Worked out on every read, so a changed
 * report or rule shows at once.
 */
@RestController
public class DecisionController {
  private final DecisionService decisions;
  private final PropertyService properties;
  private final ObjectMapper mapper;

  public DecisionController(DecisionService decisions, PropertyService properties, ObjectMapper mapper) {
    this.decisions = decisions;
    this.properties = properties;
    this.mapper = mapper;
  }

  public record View(Inputs inputs, String updatedAt, Decision decision) {}

  @GetMapping("/v1/properties/{propertyId}/decision")
  public ResponseEntity<View> get(@PathVariable String propertyId, HttpServletRequest request) throws IOException {
    Workspace workspace = report(request, propertyId);
    if (workspace.isSample()) return ResponseEntity.ok(sample(mapper.readTree(workspace.getBody())));
    Figures f = decisions.known(propertyId).orElse(null);
    return answer(f == null ? new View(null, null, decide(workspace, Inputs.NONE)) : new View(f.getInputs(), f.getUpdatedAt(), decide(workspace, f.getInputs())));
  }

  @PutMapping("/v1/properties/{propertyId}/decision/inputs")
  public ResponseEntity<View> save(@PathVariable String propertyId, @Valid @RequestBody Inputs inputs, HttpServletRequest request) {
    Workspace workspace = report(request, propertyId);
    if (workspace.isSample()) {
      throw new ApiProblem(HttpStatus.FORBIDDEN, "sample-property", "This is the sample property", "Figures cannot be saved on the sample property.");
    }
    List<ApiProblem.FieldError> dates = IntStream.range(0, inputs.comparables().size()).filter(i -> !isDate(inputs.comparables().get(i).date()))
        .mapToObj(i -> new ApiProblem.FieldError("comparables." + i + ".date", "invalid", "Invalid ISO date")).toList();
    if (!dates.isEmpty()) throw new ApiProblem(HttpStatus.BAD_REQUEST, "validation", "Request is not valid", "One or more fields are invalid.", dates);
    List<String> problems = inputs.problems(Times.todayInIndia().toString());
    if (!problems.isEmpty()) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "invalid-decision-inputs", "Some figures need correcting", String.join(" ", problems),
          problems.stream().map(p -> new ApiProblem.FieldError("inputs", "invalid", p)).toList());
    }
    Figures f = decisions.save(propertyId, Actor.from(request).id(), inputs);
    // Neither the event nor the audit log carries the figures themselves.
    AuditDetail.describe("Purchase figures saved by the owner", "property", propertyId, null, null);
    return answer(new View(inputs, f.getUpdatedAt(), decide(workspace, inputs)));
  }

  private Workspace report(HttpServletRequest request, String propertyId) {
    Actor actor = Actor.from(request).requireRole("customer");
    Workspace workspace = properties.workspace(propertyId).orElse(null);
    if (workspace != null && workspace.isSample()) return workspace;
    properties.find(propertyId).filter(p -> p.getCreatedBy().equals(actor.id())).orElseThrow(() -> ApiProblem.notFound("Property " + propertyId));
    if (workspace == null) throw new ApiProblem(HttpStatus.CONFLICT, "no-report-yet", "No report yet", "The decision view needs a delivered report for this property.");
    return workspace;
  }

  private Decision decide(Workspace workspace, Inputs inputs) {
    return DecisionRules.decide(properties.current(workspace), inputs, Times.todayInIndia().toString(), Times.now());
  }

  /** Illustrative figures on the report's own date, so the example never changes. */
  private View sample(JsonNode workspace) throws IOException {
    try (InputStream in = getClass().getResourceAsStream("/sample-decision.json")) {
      Inputs inputs = mapper.readValue(in, Inputs.class);
      String day = workspace.path("report").path("issuedAt").asString();
      return new View(inputs, null, DecisionRules.decide(workspace, inputs, day, day + "T00:00:00Z"));
    }
  }

  private static ResponseEntity<View> answer(View view) {
    return ResponseEntity.ok().header("Cache-Control", "private, no-store").body(view);
  }

  private static boolean isDate(String text) {
    try {
      LocalDate.parse(text);
      return true;
    } catch (DateTimeParseException e) {
      return false;
    }
  }
}
