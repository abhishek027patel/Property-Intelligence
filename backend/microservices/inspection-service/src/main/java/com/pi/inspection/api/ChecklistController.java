package com.pi.inspection.api;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import com.pi.inspection.domain.ChecklistRules;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Checklists and taxonomy (SSOT 23, 140.4). Platform admins draft and submit; a second person with checklists.approve
 * (engineer review) approves, which publishes the version. Same API as the monolith's checklists module.
 */
@RestController
public class ChecklistController {
  private final ChecklistRecordRepository checklists;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public ChecklistController(ChecklistRecordRepository checklists, OutboxRepository outbox, ObjectMapper mapper) {
    this.checklists = checklists;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  /** Same limits as editSchema in the monolith. */
  public record EditRequest(@NotBlank @Size(min = 3, max = 120) String title, @NotNull @Size(max = 200) List<@Valid ItemBody> items,
      @NotNull @Size(max = 1000) String changeNote) {}

  public record ItemBody(@NotNull @Size(max = 10) String id, @NotNull @Pattern(regexp = "Structure|Electrical|Plumbing|Interior|Exterior") String category,
      @NotNull @Size(max = 160) String label, @NotNull @Size(max = 1000) String guidance, @Valid MeasurementBody measurement,
      @Valid TaxonomyBody taxonomy) {
    Checklist.Item toDomain() {
      return new Checklist.Item(id.trim(), category, label.trim(), guidance.trim(),
          measurement == null ? null : new Checklist.Measurement(measurement.label().trim(), measurement.unit().trim()),
          taxonomy == null ? null : taxonomy.toDomain());
    }
  }

  public record MeasurementBody(@NotNull @Size(max = 60) String label, @NotNull @Size(max = 20) String unit) {}

  public record TaxonomyBody(@NotNull @Size(max = 120) String defectCategory, @NotNull @Pattern(regexp = "CRITICAL|HIGH|MEDIUM|LOW") String typicalSeverity,
      @NotNull @Size(max = 500) String evidenceRequirement, @NotNull @Size(max = 500) String recommendedAction,
      @NotNull @Size(max = 500) String escalationCriteria, boolean professionalReview, boolean reinspection) {
    Checklist.Taxonomy toDomain() {
      return new Checklist.Taxonomy(defectCategory.trim(), typicalSeverity, evidenceRequirement.trim(), recommendedAction.trim(),
          escalationCriteria.trim(), professionalReview, reinspection);
    }
  }

  @GetMapping("/v1/admin/checklists")
  public List<Map<String, Object>> list(HttpServletRequest request) {
    requireView(Actor.from(request));
    return checklists.findAll().stream().map(ChecklistRecord::getBody)
        .sorted(Comparator.comparing(Checklist::family).thenComparing(Checklist::version, Comparator.reverseOrder()))
        .map(c -> {
          Map<String, Object> row = withoutItems(c);
          row.put("itemCount", c.items().size());
          return row;
        }).toList();
  }

  @GetMapping("/v1/admin/checklists/{id}")
  public Map<String, Object> get(@PathVariable String id, HttpServletRequest request) {
    requireView(Actor.from(request));
    return view(load(id));
  }

  @PostMapping("/v1/admin/checklists/{id}/new-version")
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public Map<String, Object> newVersion(@PathVariable String id, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("checklists.manage");
    Checklist base = load(id).getBody();
    List<Checklist> all = all();
    if (all.stream().anyMatch(c -> c.family().equals(base.family())
        && (c.status() == Checklist.Status.DRAFT || c.status() == Checklist.Status.IN_REVIEW))) {
      throw new ApiProblem(HttpStatus.CONFLICT, "draft-exists", "A draft already exists", "Finish or return the existing draft first.");
    }
    Checklist draft = ChecklistRules.newDraftFrom(base, actor.id(), all);
    Map<String, Object> saved = save(new ChecklistRecord(draft));
    AuditDetail.describe("Checklist draft " + draft.id() + " started from " + base.id(), "checklist", draft.id(), null, AuditDetail.fields("status", "DRAFT"));
    return saved;
  }

  @PutMapping("/v1/admin/checklists/{id}")
  @Transactional
  public Map<String, Object> edit(@PathVariable String id, @Valid @RequestBody EditRequest body, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("checklists.manage");
    ChecklistRecord stored = load(id);
    if (!stored.getBody().author().equals(actor.id())) {
      throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Only the author edits a draft", null);
    }
    return apply(stored, ChecklistRules.editDraft(stored.getBody(), body.title().trim(),
        body.items().stream().map(ItemBody::toDomain).toList(), body.changeNote().trim()), "Not allowed for this checklist",
        "Checklist draft edited", AuditDetail.fields("items", stored.getBody().items().size()));
  }

  @PostMapping("/v1/admin/checklists/{id}/submit")
  @Transactional
  public Map<String, Object> submit(@PathVariable String id, HttpServletRequest request) {
    Actor.from(request).require("checklists.manage");
    ChecklistRecord stored = load(id);
    return apply(stored, ChecklistRules.submitForReview(stored.getBody(), now()), "Not allowed for this checklist",
        "Checklist submitted for review", AuditDetail.fields("status", stored.getBody().status().name()));
  }

  @PostMapping("/v1/admin/checklists/{id}/return")
  @Transactional
  public Map<String, Object> returnToDraft(@PathVariable String id, HttpServletRequest request) {
    Actor.from(request).require("checklists.approve");
    ChecklistRecord stored = load(id);
    return apply(stored, ChecklistRules.returnToDraft(stored.getBody()), "Not allowed for this checklist",
        "Checklist returned to draft", AuditDetail.fields("status", stored.getBody().status().name()));
  }

  @PostMapping("/v1/admin/checklists/{id}/approve")
  @Transactional
  public Map<String, Object> approve(@PathVariable String id, HttpServletRequest request) {
    Actor actor = Actor.from(request).require("checklists.approve");
    ChecklistRecord stored = load(id);
    ChecklistRules.Result result = ChecklistRules.approveAndPublish(stored.getBody(), actor.id(), now(), all());
    if (result instanceof ChecklistRules.Ok ok) {
      for (Checklist retired : ok.retired()) {
        ChecklistRecord r = load(retired.id());
        r.set(retired);
        checklists.save(r);
        event(retired);
      }
    }
    return apply(stored, result, "Cannot approve", "Checklist " + id + " approved and published",
        AuditDetail.fields("status", stored.getBody().status().name()));
  }

  private Map<String, Object> apply(ChecklistRecord stored, ChecklistRules.Result result, String title, String action, Map<String, Object> before) {
    if (result instanceof ChecklistRules.Fail fail) throw new ApiProblem(HttpStatus.CONFLICT, "conflict", title, fail.reason());
    Checklist next = ((ChecklistRules.Ok) result).value();
    stored.set(next);
    Map<String, Object> saved = save(stored);
    AuditDetail.describe(action, "checklist", next.id(), before, AuditDetail.fields("status", next.status().name(), "items", next.items().size()));
    return saved;
  }

  private Map<String, Object> save(ChecklistRecord record) {
    ChecklistRecord saved = checklists.saveAndFlush(record);
    event(saved.getBody());
    return view(saved);
  }

  private void event(Checklist c) {
    try {
      outbox.save(new OutboxEvent("ChecklistChanged", c.id(), mapper.writeValueAsString(Map.of("checklistId", c.id(), "status", c.status().name()))));
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  private Map<String, Object> view(ChecklistRecord r) {
    Map<String, Object> out = withoutItems(r.getBody());
    out.put("items", r.getBody().items());
    out.put("recordVersion", r.getRecordVersion());
    return out;
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> withoutItems(Checklist c) {
    Map<String, Object> out = new LinkedHashMap<>(mapper.convertValue(c, Map.class));
    out.remove("items");
    return out;
  }

  private static void requireView(Actor actor) {
    if (!actor.can("checklists.manage") && !actor.can("checklists.approve") && !actor.can("jobs.view")) {
      throw new ApiProblem(HttpStatus.FORBIDDEN, "forbidden", "Not allowed for this role", "Needs checklists.manage.");
    }
  }

  private ChecklistRecord load(String id) {
    return checklists.findById(id).orElseThrow(() -> ApiProblem.notFound("Checklist " + id));
  }

  private List<Checklist> all() {
    return checklists.findAll().stream().map(ChecklistRecord::getBody).toList();
  }

  private static String now() {
    return OffsetDateTime.now().toString();
  }
}
