package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRules;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/** Runs the shared cases in packages/domain/test/vectors/checklists.json (the TypeScript rules pass the same file). */
class ChecklistRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final JsonNode VECTORS = load();

  private static JsonNode load() {
    try {
      return MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "checklists.json").toFile());
    } catch (tools.jackson.core.JacksonException e) {
      throw new IllegalStateException("Shared rule cases not found; run the tests from the service directory", e);
    }
  }

  private static Checklist checklist(JsonNode n) {
    try {
      return MAPPER.treeToValue(n, Checklist.class);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  private static List<Checklist> checklists(JsonNode n) {
    List<Checklist> out = new ArrayList<>();
    n.forEach(c -> out.add(checklist(c)));
    return out;
  }

  /** The TypeScript result shape: { ok: true, value[, retired] } or { ok: false, reason }. */
  private static JsonNode json(ChecklistRules.Result r, boolean withRetired) {
    ObjectNode out = MAPPER.createObjectNode();
    if (r instanceof ChecklistRules.Ok ok) {
      out.put("ok", true);
      out.set("value", MAPPER.valueToTree(ok.value()));
      if (withRetired) out.set("retired", MAPPER.valueToTree(ok.retired()));
    } else {
      out.put("ok", false);
      out.put("reason", ((ChecklistRules.Fail) r).reason());
    }
    return out;
  }

  private static Stream<DynamicTest> run(String rule, Function<JsonNode, JsonNode> actual) {
    return StreamSupport.stream(VECTORS.path(rule).spliterator(), false).map(c -> DynamicTest.dynamicTest(rule + ": " + c.path("name").asString(), () -> {
      JsonNode result = actual.apply(c);
      assertThat(result).isEqualTo(c.path("expected"));
    }));
  }

  @TestFactory
  Stream<DynamicTest> rules() {
    return Stream.of(
        run("itemsProblems", c -> MAPPER.valueToTree(ChecklistRules.itemsProblems(checklist(MAPPER.createObjectNode()
            .put("id", "X").put("family", "X").put("version", 0).set("items", c.path("items"))).items()))),
        run("submitForReview", c -> json(ChecklistRules.submitForReview(checklist(c.path("version")), c.path("at").asString()), false)),
        run("returnToDraft", c -> json(ChecklistRules.returnToDraft(checklist(c.path("version"))), false)),
        run("approveAndPublish", c -> json(ChecklistRules.approveAndPublish(checklist(c.path("version")), c.path("approver").asString(),
            c.path("at").asString(), checklists(c.path("all"))), true)),
        run("newDraftFrom", c -> MAPPER.valueToTree(ChecklistRules.newDraftFrom(checklist(c.path("base")), c.path("author").asString(),
            checklists(c.path("all"))))))
        .flatMap(s -> s);
  }
}
