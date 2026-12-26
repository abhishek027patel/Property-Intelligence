package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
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
    } catch (tools.jackson.core.JacksonException e) {
      throw new IllegalStateException("Shared rule cases not found; run the tests from the service directory", e);
    }
  }

  private static Stream<JsonNode> cases(JsonNode array) {
    return StreamSupport.stream(array.spliterator(), false);
  }

  @TestFactory
  Stream<DynamicTest> reportProblems() {
    return cases(VECTORS.path("reportProblems")).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      ReportDraft draft = MAPPER.convertValue(c.path("draft"), ReportDraft.class);
      List<String> expected = MAPPER.convertValue(c.path("expected"), new TypeReference<>() {});
      assertThat(ReportRules.reportProblems(draft)).containsExactlyElementsOf(expected);
    }));
  }

  @TestFactory
  Stream<DynamicTest> forbiddenWording() {
    return cases(VECTORS.path("forbiddenWording")).map(c -> DynamicTest.dynamicTest(c.path("text").asString(), () ->
        assertThat(ReportRules.forbiddenWording(c.path("text").asString())).isEqualTo(c.path("expected").isNull() ? null : c.path("expected").asString())));
  }

  @TestFactory
  Stream<DynamicTest> findingsFromInspection() {
    JsonNode spec = VECTORS.path("reportFindingsFromInspection");
    List<Checklist.Item> checklist = MAPPER.convertValue(spec.path("checklist"), new TypeReference<>() {});
    return cases(spec.path("cases")).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      JsonNode actual = MAPPER.valueToTree(ReportRules.findingsFromInspection(MAPPER.convertValue(c.path("draft"), InspectionDraft.class), checklist));
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }

  @TestFactory
  Stream<DynamicTest> coverageFromInspection() {
    JsonNode spec = VECTORS.path("coverageFromInspection");
    List<Checklist.Item> checklist = MAPPER.convertValue(spec.path("checklist"), new TypeReference<>() {});
    return cases(spec.path("cases")).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      JsonNode actual = MAPPER.valueToTree(ReportRules.coverageFromInspection(MAPPER.convertValue(c.path("draft"), InspectionDraft.class), checklist));
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }

  @TestFactory
  Stream<DynamicTest> coverageProblems() {
    return cases(VECTORS.path("coverageProblems")).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      List<ReportDraft.DraftSystem> inspected = c.path("inspected").isNull() ? null : MAPPER.convertValue(c.path("inspected"), new TypeReference<>() {});
      List<String> expected = MAPPER.convertValue(c.path("expected"), new TypeReference<>() {});
      assertThat(ReportRules.coverageProblems(MAPPER.convertValue(c.path("draft"), ReportDraft.class), inspected)).containsExactlyElementsOf(expected);
    }));
  }
}
