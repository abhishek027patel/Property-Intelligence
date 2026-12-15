package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.InspectionDraft;
import com.pi.inspection.domain.ReportDraft;
import com.pi.inspection.domain.ReportRules;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/** Runs the shared cases in packages/domain/test/vectors/report.json (the TypeScript rules pass the same file). */
class ReportRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final JsonNode VECTORS = load();

  private static JsonNode load() {
    try {
      return MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "report.json").toFile());
    } catch (java.io.IOException e) {
      throw new IllegalStateException("Shared rule cases not found; run the tests from the service directory", e);
    }
  }

  private static Stream<JsonNode> cases(JsonNode array) {
    return StreamSupport.stream(array.spliterator(), false);
  }

  @TestFactory
  Stream<DynamicTest> reportProblems() {
    return cases(VECTORS.path("reportProblems")).map(c -> DynamicTest.dynamicTest(c.path("name").asText(), () -> {
      ReportDraft draft = MAPPER.convertValue(c.path("draft"), ReportDraft.class);
      List<String> expected = MAPPER.convertValue(c.path("expected"), new TypeReference<>() {});
      assertThat(ReportRules.reportProblems(draft)).containsExactlyElementsOf(expected);
    }));
  }

  @TestFactory
  Stream<DynamicTest> forbiddenWording() {
    return cases(VECTORS.path("forbiddenWording")).map(c -> DynamicTest.dynamicTest(c.path("text").asText(), () ->
        assertThat(ReportRules.forbiddenWording(c.path("text").asText())).isEqualTo(c.path("expected").isNull() ? null : c.path("expected").asText())));
  }

  @TestFactory
  Stream<DynamicTest> findingsFromInspection() {
    JsonNode spec = VECTORS.path("reportFindingsFromInspection");
    List<Checklist.Item> checklist = MAPPER.convertValue(spec.path("checklist"), new TypeReference<>() {});
    return cases(spec.path("cases")).map(c -> DynamicTest.dynamicTest(c.path("name").asText(), () -> {
      JsonNode actual = MAPPER.valueToTree(ReportRules.findingsFromInspection(MAPPER.convertValue(c.path("draft"), InspectionDraft.class), checklist));
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }
}
