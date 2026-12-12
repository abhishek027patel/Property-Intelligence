package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.InspectionDraft;
import com.pi.inspection.domain.InspectionRules;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/** Runs the shared cases in packages/domain/test/vectors/inspection.json (the TypeScript rules pass the same file). */
class InspectionRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final JsonNode VECTORS = load();
  private static final List<Checklist.Item> CHECKLIST = MAPPER.convertValue(VECTORS.path("checklist"), new TypeReference<>() {});

  private static JsonNode load() {
    try {
      return MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "inspection.json").toFile());
    } catch (java.io.IOException e) {
      throw new IllegalStateException("Shared rule cases not found; run the tests from the service directory", e);
    }
  }

  private static Stream<JsonNode> cases(String rule) {
    return StreamSupport.stream(VECTORS.path(rule).spliterator(), false);
  }

  private static InspectionDraft draft(JsonNode c) {
    return MAPPER.convertValue(c.path("draft"), InspectionDraft.class);
  }

  @TestFactory
  Stream<DynamicTest> checkSubmission() {
    return cases("checkSubmission").map(c -> DynamicTest.dynamicTest(c.path("name").asText(), () -> {
      JsonNode actual = MAPPER.valueToTree(InspectionRules.checkSubmission(draft(c), CHECKLIST));
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }

  @TestFactory
  Stream<DynamicTest> qaItemsFromInspection() {
    return cases("qaItemsFromInspection").map(c -> DynamicTest.dynamicTest(c.path("name").asText(), () -> {
      JsonNode actual = MAPPER.valueToTree(InspectionRules.qaItems(draft(c), CHECKLIST));
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }

  @Test
  void roomNumbersAreReadLikeJavaScriptNumber() {
    var room = new InspectionDraft.Room("r", "Hall", " 3.5 ", "1e1", "0x10");
    assertThat(InspectionRules.roomProblems(room)).isEmpty();
    assertThat(InspectionRules.roomProblems(new InspectionDraft.Room("r", "Hall", "3,5", "NaN", "2d"))).hasSize(3);
  }
}
