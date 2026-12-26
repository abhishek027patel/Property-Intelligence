package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import com.pi.inspection.domain.ReportCorrection;
import com.pi.inspection.domain.ReportDraft;
import com.pi.inspection.domain.ReportDraft.DraftFinding;
import com.pi.inspection.domain.ReportRecord;
import com.pi.inspection.domain.ReportRules;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Correcting an approved report: the shared rule cases, and that the approved version is never lost. */
class ReportCorrectionTest {
  private static final ObjectMapper JSON = new ObjectMapper();
  private final JsonNode shared = JSON.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "report-corrections.json").toFile());

  private static ReportCorrection correction(String id, String status) {
    return new ReportCorrection(id, "JOB-1", "Flat", "2026-12-25T10:00:00.000Z", "CUSTOMER", "cust-1", "Asha", "COSTS", "Costs", "Wrong amount", "Another amount", status, null, null, null, null);
  }

  private static ReportDraft draft(int version) {
    return new ReportDraft("JOB-1", "P-1", "Flat", "Indore", null, "Signal", "Version " + version, "", "", List.of(), List.of(), version, "at", "QA");
  }

  private Stream<DynamicTest> each(String kind, java.util.function.Consumer<JsonNode> check) {
    return StreamSupport.stream(shared.path(kind).spliterator(), false).map(c -> DynamicTest.dynamicTest(kind + ": " + c.path("name").asString(), () -> check.accept(c)));
  }

  @TestFactory
  Stream<DynamicTest> sharedCases() {
    List<DraftFinding> findings = List.of(new DraftFinding("F-1", "Crack", "Structure", "", "", "LOW", "LOW", "", "INSPECTOR_OBSERVED", false, null, null, null, "", "NOT_REQUIRED", null));
    return Stream.of(
        each("problems", c -> assertThat(ReportCorrection.problems(c.path("input").path("about").asString(), c.path("input").path("wrong").asString(),
            c.path("input").path("suggestion").asString(), findings, c.path("waiting").asInt())).isEqualTo(texts(c.path("expected")))),
        each("decision", c -> assertThat(correction("RC-1", c.path("status").asString()).decisionProblem(c.path("decision").asString(), c.path("note").asString()))
            .isEqualTo(c.path("expected").isNull() ? null : c.path("expected").asString())),
        each("publish", c -> assertThat(ReportCorrection.publishProblems(draft(1), draft(c.path("version").asInt()), c.path("note").asString())).isEqualTo(texts(c.path("expected")))))
        .flatMap(s -> s);
  }

  private static List<String> texts(JsonNode list) {
    return StreamSupport.stream(list.spliterator(), false).map(JsonNode::asString).toList();
  }

  @Test
  void theApprovedReportStaysUntilTheCorrectedOneIsPublished() {
    ReportRecord r = new ReportRecord(draft(1));
    r.setCorrections(List.of(correction("RC-1", "ACCEPTED"), correction("RC-2", "REJECTED")));
    r.correcting("2026-12-25T11:00:00.000Z", "QA");
    for (int i = 0; i < 120; i++) r.save(draft(r.nextVersion()));
    assertThat(r.getCurrent().version()).isEqualTo(1);
    assertThat(r.draft().version()).isEqualTo(121);
    assertThat(r.getVersions()).hasSize(101).first().satisfies(v -> assertThat(v.version()).isEqualTo(1));

    assertThat(r.publishCorrected("2026-12-25T12:00:00.000Z", "The amount was wrong.", "QA").replaced()).isEqualTo(1);
    assertThat(r.getCurrent().version()).isEqualTo(121);
    assertThat(r.getRevision()).isNull();
    assertThat(r.isCorrectionWaiting()).isFalse();
    assertThat(r.getCorrections()).extracting(ReportCorrection::status).containsExactly("PUBLISHED", "REJECTED");
    assertThat(ReportRules.reportProblems(r.getCurrent())).isNotEmpty();
  }

  @Test
  void theCopyGoesWhenNothingIsAcceptedAnyMore() {
    ReportRecord r = new ReportRecord(draft(1));
    r.setCorrections(List.of(correction("RC-1", "ACCEPTED")));
    r.correcting("at", "QA");
    r.save(draft(2));
    r.setCorrections(List.of(correction("RC-1", "REJECTED")));
    r.correcting("at", "QA");
    assertThat(r.draft().version()).isEqualTo(1);
    assertThat(r.nextVersion()).as("a number is never used twice").isEqualTo(3);
  }
}
