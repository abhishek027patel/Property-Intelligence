package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.InspectorProfile;
import com.pi.inspection.domain.InspectorRules;
import com.pi.inspection.domain.JobState;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.domain.JobState.QaDecision;
import com.pi.inspection.domain.JobState.QaFindingReview;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;

/** Runs the shared cases in packages/domain/test/vectors/inspectors.json (the TypeScript rules pass the same file). */
class InspectorRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final JsonNode VECTORS = load();

  private static JsonNode load() {
    try {
      return MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "inspectors.json").toFile());
    } catch (java.io.IOException e) {
      throw new IllegalStateException("Shared rule cases not found; run the tests from the service directory", e);
    }
  }

  private static Stream<JsonNode> cases(String rule) {
    return StreamSupport.stream(VECTORS.path(rule).spliterator(), false);
  }

  private static List<String> strings(JsonNode array) {
    List<String> out = new ArrayList<>();
    array.forEach(n -> out.add(n.asText()));
    return out;
  }

  private static InspectorProfile inspector(JsonNode n) {
    List<InspectorProfile.Unavailability> leave = new ArrayList<>();
    n.path("unavailable").forEach(u -> leave.add(new InspectorProfile.Unavailability(LocalDate.parse(u.path("from").asText()),
        LocalDate.parse(u.path("to").asText()), u.path("reason").asText())));
    return new InspectorProfile(n.path("id").asText(), n.path("name").asText(), strings(n.path("cities")), strings(n.path("qualifications")),
        n.path("active").asBoolean(), n.path("userId").isNull() ? null : n.path("userId").asText(), leave, n.path("dailyCapacity").asInt());
  }

  private static List<JobState> jobs(JsonNode array) {
    List<JobState> out = new ArrayList<>();
    array.forEach(j -> {
      List<QaFindingReview> qa = new ArrayList<>();
      j.path("qa").forEach(q -> qa.add(new QaFindingReview(q.path("findingId").asText(), q.path("title").asText(), q.path("severity").asText(),
          q.path("evidenceCount").asInt(), QaDecision.valueOf(q.path("decision").asText()), q.path("note").asText())));
      out.add(new JobState(j.path("id").asText(), "P", JobStatus.valueOf(j.path("status").asText()), PaymentStatus.PAID,
          j.path("scheduledAt").isNull() ? null : OffsetDateTime.parse(j.path("scheduledAt").asText()),
          j.path("inspectorId").isNull() ? null : j.path("inspectorId").asText(), qa, List.of()));
    });
    return out;
  }

  @TestFactory
  Stream<DynamicTest> schedulingProblems() {
    return cases("schedulingProblems").map(c -> DynamicTest.dynamicTest(c.path("name").asText(), () ->
        assertThat(InspectorRules.schedulingProblems(inspector(c.path("inspector")), c.path("job").path("id").asText(),
            c.path("job").path("city").asText(), OffsetDateTime.parse(c.path("scheduledAt").asText()), jobs(c.path("jobs"))))
            .containsExactlyElementsOf(strings(c.path("expected")))));
  }

  @TestFactory
  Stream<DynamicTest> workload() {
    return cases("workload").map(c -> DynamicTest.dynamicTest(c.path("name").asText(), () -> {
      JsonNode actual = MAPPER.valueToTree(InspectorRules.workload(c.path("inspectorId").asText(), jobs(c.path("jobs"))));
      assertThat(actual).isEqualTo(c.path("expected"));
    }));
  }
}
