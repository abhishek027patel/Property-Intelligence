package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.JobController;
import com.pi.inspection.api.JobService;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.security.Access;
import java.time.OffsetDateTime;
import java.util.Arrays;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** Per-action permissions (SSOT 140.3), the same table as packages/domain/src/access.ts. */
class AccessTest {
  private final JobService service = mock(JobService.class);
  private final JobController controller = new JobController(service);

  private static MockHttpServletRequest as(String id, String roles) {
    MockHttpServletRequest r = new MockHttpServletRequest();
    r.addHeader("X-Actor-Id", id);
    r.addHeader("X-Actor-Role", roles);
    return r;
  }

  private static int status(Runnable call) {
    try {
      call.run();
      return 200;
    } catch (ResponseStatusException e) {
      return e.getStatusCode().value();
    } catch (ApiProblem e) {
      return e.status().value();
    }
  }

  @Test
  void everyActionHasAPermission() {
    for (Class<?> type : JobAction.class.getPermittedSubclasses()) {
      JobAction sample = sampleOf(type);
      assertThat(Access.JOB_ACTION_PERMISSION).containsKey(JobAction.type(sample));
    }
  }

  @Test
  void customersAndInspectorsCannotReadTheJobList() {
    assertThat(status(() -> controller.list(null, as("c1", "customer")))).isEqualTo(403);
    assertThat(status(() -> controller.get("JOB-1", as("i1", "inspector")))).isEqualTo(403);
    assertThat(status(() -> controller.list(null, as("o1", "operations")))).isEqualTo(200);
  }

  @Test
  void eachActionNeedsItsOwnPermission() {
    assertThat(status(() -> controller.act("JOB-1", new JobAction.MarkPaid(), as("q1", "qa")))).isEqualTo(403);
    assertThat(status(() -> controller.act("JOB-1", new JobAction.Approve(), as("o1", "operations")))).isEqualTo(403);
    assertThat(status(() -> controller.act("JOB-1", new JobAction.Cancel("x"), as("c1", "customer")))).isEqualTo(403);
    verify(service, never()).apply(anyString(), any(), anyString());
    assertThat(status(() -> controller.act("JOB-1", new JobAction.MarkPaid(), as("o1", "operations")))).as("money needs its record").isEqualTo(422);
    verify(service, never()).apply(anyString(), any(), anyString());
    assertThat(status(() -> controller.act("JOB-1", new JobAction.Cancel("x"), as("o1", "operations")))).isEqualTo(200);
  }

  @Test
  void inspectorsActOnlyOnTheirOwnJobs() {
    when(service.isAssignedTo("JOB-1", "ins-7")).thenReturn(true);
    assertThat(status(() -> controller.act("JOB-1", new JobAction.Start(), as("ins-8", "inspector")))).isEqualTo(403);
    assertThat(status(() -> controller.act("JOB-1", new JobAction.Start(), as("ins-7", "inspector")))).isEqualTo(200);
    verify(service).apply(eq("JOB-1"), any(), eq("ins-7"));
  }

  @Test
  void internalNotesAreForStaffOnly() {
    var body = new JobController.NotesRequest("Seller prefers mornings");
    assertThat(status(() -> controller.notes("JOB-1", body, as("c1", "customer")))).isEqualTo(403);
    assertThat(status(() -> controller.notes("JOB-1", body, as("i1", "inspector")))).isEqualTo(403);
    assertThat(status(() -> controller.notes("JOB-1", body, as("o1", "operations")))).isEqualTo(200);
  }

  private static JobAction sampleOf(Class<?> type) {
    try {
      var ctor = type.getDeclaredConstructors()[0];
      Object[] args = Arrays.stream(ctor.getParameterTypes()).map(t -> t == OffsetDateTime.class ? OffsetDateTime.now() : null).toArray();
      return (JobAction) ctor.newInstance(args);
    } catch (ReflectiveOperationException e) {
      throw new IllegalStateException(e);
    }
  }
}
