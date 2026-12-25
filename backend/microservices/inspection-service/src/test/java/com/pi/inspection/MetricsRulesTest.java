package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.JobState.AuditEntry;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.domain.MetricsRules;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/** Runs the dashboardMetrics cases in packages/domain/test/vectors/records.json. */
class MetricsRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();

  @TestFactory
  Stream<DynamicTest> dashboardMetrics() throws Exception {
    JsonNode vectors = MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "records.json").toFile());
    return StreamSupport.stream(vectors.path("dashboardMetrics").spliterator(), false).map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      List<MetricsRules.Job> jobs = new ArrayList<>();
      for (JsonNode j : c.path("jobs")) {
        List<AuditEntry> audit = new ArrayList<>();
        j.path("audit").forEach(a -> audit.add(new AuditEntry(OffsetDateTime.parse(a.path("at").asString()), a.path("actor").asString(), a.path("action").asString())));
        jobs.add(new MetricsRules.Job(j.path("id").asString(), JobStatus.valueOf(j.path("status").asString()), PaymentStatus.valueOf(j.path("payment").asString()),
            j.path("priceInr").asInt(), OffsetDateTime.parse(j.path("requestedAt").asString()), j.path("inspectorId").isNull() ? null : j.path("inspectorId").asString(), audit));
      }
      List<String> ids = new ArrayList<>();
      c.path("inspectorIds").forEach(i -> ids.add(i.asString()));
      JsonNode actual = MetricsRules.dashboardMetrics(jobs, ids);
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }
}
