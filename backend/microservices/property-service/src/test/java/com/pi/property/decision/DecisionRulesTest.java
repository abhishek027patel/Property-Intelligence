package com.pi.property.decision;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** The shared cases in packages/domain/test/vectors/decision.json (the TypeScript rules pass the same file). */
class DecisionRulesTest {
  private static final ObjectMapper JSON = new ObjectMapper();
  private final JsonNode shared = JSON.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "decision.json").toFile());

  /** As text and back, as an answer is read: 5 and 5L are the same number then. */
  private static JsonNode read(Object value) {
    return JSON.readTree(JSON.writeValueAsString(value));
  }

  @TestFactory
  Stream<DynamicTest> decide() {
    return StreamSupport.stream(shared.path("cases").spliterator(), false).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      JsonNode workspace = shared.path("workspaces").path(c.path("workspace").asString());
      Decision d = DecisionRules.decide(workspace, JSON.treeToValue(c.path("inputs"), Inputs.class), c.path("today").asString(), c.path("computedAt").asString());
      assertThat(read(d)).isEqualTo(c.path("decision"));
      assertThat(read(DecisionService.withDecision(JSON, workspace.path("records").path("costs"), d))).isEqualTo(c.path("costs"));
    }));
  }

  @TestFactory
  Stream<DynamicTest> problems() {
    return StreamSupport.stream(shared.path("problems").spliterator(), false).map(c -> DynamicTest.dynamicTest(c.path("name").asString(),
        () -> assertThat(read(JSON.treeToValue(c.path("inputs"), Inputs.class).problems("2026-12-20"))).isEqualTo(c.path("expected"))));
  }
}
