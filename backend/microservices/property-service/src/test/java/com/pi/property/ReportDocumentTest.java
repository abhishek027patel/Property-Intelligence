package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;

import com.pi.property.report.ReportDocument;
import com.pi.property.report.ReportPdf;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** The report's PDF is, byte for byte, the one the monolith makes (packages/domain/test/vectors/report-document.json). */
class ReportDocumentTest {
  @TestFactory
  Stream<DynamicTest> theSamePdf() {
    JsonNode cases = new ObjectMapper().readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "report-document.json").toFile());
    return StreamSupport.stream(cases.spliterator(), false).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      ReportDocument doc = ReportDocument.of(c.path("workspace"), Instant.parse(c.path("generatedAt").asString()));
      assertThat(doc.footer()).isEqualTo(c.path("document").path("footer").asString());
      assertThat(doc.fileName()).isEqualTo(c.path("document").path("fileName").asString());
      assertThat(doc.blocks()).hasSize(c.path("document").path("blocks").size());
      assertThat(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(ReportPdf.render(doc)))).isEqualTo(c.path("pdfSha256").asString());
    }));
  }
}
