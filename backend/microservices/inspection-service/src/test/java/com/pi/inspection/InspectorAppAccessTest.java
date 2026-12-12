package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.InspectorAppController;
import com.pi.inspection.api.JobService;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import com.pi.inspection.domain.DraftRecordRepository;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.InspectorProfile;
import com.pi.inspection.domain.InspectorProfileRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** SSOT 140.3: inspectors see only jobs assigned to them; others get 404, not 403. */
class InspectorAppAccessTest {
  private final InspectionJobRepository jobs = mock(InspectionJobRepository.class);
  private final InspectorProfileRepository inspectors = mock(InspectorProfileRepository.class);
  private final ChecklistRecordRepository checklists = mock(ChecklistRecordRepository.class);
  private final InspectorAppController controller =
      new InspectorAppController(jobs, inspectors, checklists, mock(DraftRecordRepository.class), mock(JobService.class));

  private static MockHttpServletRequest as(String id, String roles) {
    MockHttpServletRequest r = new MockHttpServletRequest();
    r.addHeader("X-Actor-Id", id);
    r.addHeader("X-Actor-Role", roles);
    return r;
  }

  private static InspectionJob job(String id, String inspectorId) {
    InspectionJob j = mock(InspectionJob.class);
    when(j.getId()).thenReturn(id);
    when(j.getInspectorId()).thenReturn(inspectorId);
    when(j.getChecklistId()).thenReturn("RES-V0");
    when(j.getAccessContact()).thenReturn("");
    return j;
  }

  private static String outcome(Runnable call) {
    try {
      call.run();
      return "ok";
    } catch (ApiProblem e) {
      return String.valueOf(e.status().value());
    } catch (ResponseStatusException e) {
      return String.valueOf(e.getStatusCode().value());
    }
  }

  @BeforeEach
  void setUp() {
    InspectionJob mine = job("JOB-1", "INS-01");
    InspectionJob theirs = job("JOB-2", "INS-02");
    when(jobs.findAllByOrderByRequestedAtDesc()).thenReturn(List.of(mine, theirs));
    when(jobs.findById("JOB-1")).thenReturn(Optional.of(mine));
    when(jobs.findById("JOB-2")).thenReturn(Optional.of(theirs));
    // The inspector signs in with a Keycloak user linked to profile INS-01.
    when(inspectors.findAll()).thenReturn(List.of(
        new InspectorProfile("INS-01", "A", List.of("Indore"), List.of(), true, "kc-user-1", List.of(), 2),
        new InspectorProfile("INS-02", "B", List.of("Indore"), List.of(), true, null, List.of(), 2)));
    when(checklists.findById("RES-V0")).thenReturn(Optional.of(new ChecklistRecord(new Checklist("RES-V0", "RES", 0, "t",
        Checklist.Status.PUBLISHED, List.of(), "sample", null, "sample", null, ""))));
  }

  @Test
  void inspectorsSeeOnlyTheirJobs() {
    assertThat(controller.list(as("kc-user-1", "inspector"))).extracting(InspectorAppController.InspectorJob::id).containsExactly("JOB-1");
    assertThat(outcome(() -> controller.checklist("JOB-1", as("kc-user-1", "inspector")))).isEqualTo("ok");
    assertThat(outcome(() -> controller.checklist("JOB-2", as("kc-user-1", "inspector")))).isEqualTo("404");
    assertThat(controller.list(as("o1", "operations"))).hasSize(2);
  }

  @Test
  void customersAndOtherStaffCannotUseTheInspectorApp() {
    assertThat(outcome(() -> controller.list(as("c1", "customer")))).isEqualTo("403");
    assertThat(outcome(() -> controller.list(as("s1", "security_admin")))).isEqualTo("403");
  }
}
