package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.PublishRules;
import com.pi.inspection.domain.ReportCorrection;
import com.pi.inspection.domain.ReportDraft;
import com.pi.inspection.readmodel.SampleChecklist;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/** Runs the shared cases in packages/domain/test/vectors/publish.json (the TypeScript rules pass the same file). */
class PublishRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private static JsonNode read(Path path) {
    try {
      return MAPPER.readTree(path.toFile());
    } catch (tools.jackson.core.JacksonException e) {
      throw new IllegalStateException("Shared file not found; run the tests from the service directory", e);
    }
  }

  @TestFactory
  Stream<DynamicTest> publishWorkspace() {
    JsonNode vectors = read(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "publish.json"));
    return StreamSupport.stream(vectors.path("publishWorkspace").spliterator(), false).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      JsonNode in = c.path("input");
      JsonNode actual = PublishRules.publishWorkspace(MAPPER.convertValue(in.path("draft"), ReportDraft.class),
          MAPPER.convertValue(in.path("property"), PublishRules.PropertySummary.class),
          MAPPER.convertValue(in.path("evidence"), new TypeReference<List<PublishRules.StoredEvidence>>() {}),
          in.path("deliveredAt").asString(), in.path("inspectorLabel").asString(),
          in.has("corrections") ? StreamSupport.stream(in.path("corrections").spliterator(), false)
              .map(n -> new ReportCorrection.Corrected(n.path("at").asString(), n.path("version").asInt(), n.path("text").asString(), "QA", 1)).toList() : List.of());
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }

  @Test
  void theSamplePropertyIsTheFixturesScheduledJobProperty() {
    JsonNode fixture = read(Path.of("src", "main", "resources", "sample-inspection.json"));
    assertThat(fixture.path("jobs").get(0).path("propertyId").asString()).isEqualTo(SampleChecklist.SAMPLE_PROPERTY_ID);
  }
}
