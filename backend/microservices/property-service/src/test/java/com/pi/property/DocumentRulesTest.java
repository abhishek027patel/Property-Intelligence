package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.property.domain.DocumentRules;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/** Runs the missingDocuments cases in packages/domain/test/vectors/documents.json. */
class DocumentRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();

  @TestFactory
  Stream<DynamicTest> missingDocuments() throws Exception {
    JsonNode v = MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "documents.json").toFile());
    return StreamSupport.stream(v.path("missingDocuments").spliterator(), false).map(c -> DynamicTest.dynamicTest(c.path("name").asText(), () -> {
      List<DocumentRules.Doc> docs = new ArrayList<>();
      c.path("docs").forEach(d -> docs.add(new DocumentRules.Doc(d.path("type").asText(), d.path("status").asText(), d.path("stored").asBoolean())));
      JsonNode actual = MAPPER.valueToTree(DocumentRules.missing(docs));
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }
}
