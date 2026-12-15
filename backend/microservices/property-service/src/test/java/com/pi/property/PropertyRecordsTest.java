package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.property.domain.PropertyRecords;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/** Runs the property-records cases in packages/domain/test/vectors/records.json (the TypeScript rules pass the same file). */
class PropertyRecordsTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();

  private static Stream<JsonNode> cases(JsonNode array) {
    return StreamSupport.stream(array.spliterator(), false);
  }

  private static PropertyRecords.View view(JsonNode n) {
    return new PropertyRecords.View(n.path("id").asText(), n.path("title").asText(), n.path("location").asText(), n.path("source").asText(),
        n.path("createdBy").asText(), n.path("createdAt").asText(), n.path("mergedInto").isNull() || n.path("mergedInto").isMissingNode() ? null : n.path("mergedInto").asText());
  }

  private static List<PropertyRecords.View> views(JsonNode array) {
    List<PropertyRecords.View> out = new ArrayList<>();
    array.forEach(n -> out.add(view(n)));
    return out;
  }

  @TestFactory
  Stream<DynamicTest> rules() throws Exception {
    JsonNode v = MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "records.json").toFile());
    Stream<DynamicTest> similarity = cases(v.path("similarity")).map(c -> DynamicTest.dynamicTest("similarity: " + c.path("a").asText() + " / " + c.path("b").asText(),
        () -> assertThat(PropertyRecords.similarity(c.path("a").asText(), c.path("b").asText())).isCloseTo(c.path("expected").asDouble(), within(1e-9))));
    Stream<DynamicTest> duplicates = cases(v.path("duplicateCandidates")).map(c -> DynamicTest.dynamicTest("duplicateCandidates: " + c.path("name").asText(), () -> {
      List<PropertyRecords.Candidate> actual = PropertyRecords.duplicateCandidates(view(c.path("target")), views(c.path("all")));
      assertThat(actual).hasSize(c.path("expected").size());
      for (int i = 0; i < actual.size(); i++) {
        assertThat(actual.get(i).id()).isEqualTo(c.path("expected").get(i).path("id").asText());
        assertThat(actual.get(i).score()).isCloseTo(c.path("expected").get(i).path("score").asDouble(), within(1e-9));
      }
    }));
    Stream<DynamicTest> merge = cases(v.path("mergeProblem")).map(c -> DynamicTest.dynamicTest("mergeProblem: " + c.path("name").asText(), () ->
        assertThat(PropertyRecords.mergeProblem(view(c.path("from")), view(c.path("into")))).isEqualTo(c.path("expected").isNull() ? null : c.path("expected").asText())));
    JsonNode search = v.path("searchProperties");
    Map<String, String> names = MAPPER.convertValue(search.path("customerNames"), new TypeReference<>() {});
    Stream<DynamicTest> searches = cases(search.path("cases")).map(c -> DynamicTest.dynamicTest("search: \"" + c.path("q").asText() + "\"", () -> {
      List<String> expected = MAPPER.convertValue(c.path("expected"), new TypeReference<>() {});
      assertThat(PropertyRecords.search(views(search.path("all")), c.path("q").asText(), names).stream().map(PropertyRecords.View::id).toList())
          .containsExactlyElementsOf(expected);
    }));
    return Stream.of(similarity, duplicates, merge, searches).flatMap(s -> s);
  }
}
