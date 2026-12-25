package com.pi.property.decision;

import com.pi.property.audit.AuditDetail;
import com.pi.property.outbox.OutboxEvent;
import com.pi.property.outbox.OutboxRepository;
import com.pi.property.passport.Times;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** The buyer's purchase figures and what follows from them. Only the owner sees them; events never carry the figures. */
@Service
public class DecisionService {
  private final FiguresRepository figures;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public DecisionService(FiguresRepository figures, OutboxRepository outbox, ObjectMapper mapper) {
    this.figures = figures;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  public Optional<Figures> known(String propertyId) {
    return figures.findById(propertyId).filter(Figures::known);
  }

  @Transactional
  public Figures save(String propertyId, String ownerId, Inputs inputs) {
    Figures f = figures.findById(propertyId).orElseGet(() -> new Figures(propertyId));
    f.enter(ownerId, inputs, Times.now());
    outbox.save(new OutboxEvent("DecisionInputsSaved", propertyId, mapper.writeValueAsString(
        AuditDetail.fields("propertyId", propertyId, "comparables", inputs.comparables().size(), "loan", inputs.loan() != null))));
    return figures.save(f);
  }

  /** The owner's own view of the report: their figures fill the cost and negotiation parts. False when there are none. */
  public boolean fillCosts(String propertyId, ObjectNode workspace) {
    Inputs inputs = known(propertyId).map(Figures::getInputs).orElse(null);
    if (inputs == null || !workspace.path("records").path("costs").isObject()) return false;
    Decision d = DecisionRules.decide(workspace, inputs, Times.todayInIndia().toString(), Times.now());
    ((ObjectNode) workspace.get("records")).set("costs", withDecision(mapper, workspace.path("records").path("costs"), d));
    return true;
  }

  /** withDecision in packages/domain/src/decision.ts. */
  static ObjectNode withDecision(ObjectMapper mapper, JsonNode costs, Decision d) {
    ObjectNode out = (ObjectNode) costs.deepCopy();
    ArrayNode ownership = out.putArray("ownership");
    for (Decision.Line l : d.lines()) ownership.add(((ObjectNode) mapper.valueToTree(l)).without(List.of("kind", "source")));
    Set<String> excluded = new LinkedHashSet<>();
    costs.path("excluded").forEach(e -> excluded.add(e.asString()));
    excluded.addAll(d.excluded());
    out.set("excluded", mapper.valueToTree(excluded));
    ObjectNode n = ((ObjectNode) mapper.valueToTree(d.negotiation())).without(List.of("status", "sizeAdjusted", "formula"));
    if (d.negotiation().comparableCount() == 0) n.putNull("comparableCount");
    if (d.negotiation().discussionPoints().isEmpty()) n.set("discussionPoints", costs.path("negotiation").path("discussionPoints").deepCopy());
    out.set("negotiation", n);
    return out;
  }

  /** Staff merged two records of the same home. One set per property: the kept record's own figures stay, else the double's come along. */
  @Transactional
  public int move(String from, String into) {
    Figures theirs = figures.findById(from).filter(Figures::known).orElse(null);
    if (theirs == null) return 0;
    figures.delete(theirs);
    if (known(into).isPresent()) return 0;
    Figures kept = figures.findById(into).orElseGet(() -> new Figures(into));
    kept.enter(theirs.getOwnerId(), theirs.getInputs(), theirs.getUpdatedAt());
    figures.save(kept);
    return 1;
  }

  public List<Map<String, Object>> export(String customerId) {
    return figures.findByOwnerIdOrderByPropertyIdAsc(customerId).stream().filter(Figures::known)
        .map(f -> AuditDetail.fields("propertyId", f.getPropertyId(), "inputs", f.getInputs(), "updatedAt", f.getUpdatedAt())).toList();
  }

  @Transactional
  public void erase(String customerId, String pseudonym) {
    List<Figures> mine = figures.findByOwnerIdOrderByPropertyIdAsc(customerId);
    mine.forEach(f -> f.erase(pseudonym));
    figures.saveAll(mine);
  }
}
