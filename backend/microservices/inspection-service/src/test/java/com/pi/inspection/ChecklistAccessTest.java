package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.ChecklistController;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import com.pi.inspection.outbox.OutboxRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** Who may view, draft and approve checklists (checklists.manage, checklists.approve, jobs.view). */
class ChecklistAccessTest {
  private final ChecklistRecordRepository repo = mock(ChecklistRecordRepository.class);
  private final ChecklistController controller = new ChecklistController(repo, mock(OutboxRepository.class), new ObjectMapper());
  private final Checklist inReview = new Checklist("RES-V1", "RES", 1, "Residential", Checklist.Status.IN_REVIEW,
      List.of(new Checklist.Item("STR-01", "Structure", "Walls", "Note crack width and direction.", null, null)), "admin-1",
      "2026-02-01T10:00:00+05:30", null, null, "First version");

  private static MockHttpServletRequest as(String id, String roles) {
    MockHttpServletRequest r = new MockHttpServletRequest();
    r.addHeader("X-Actor-Id", id);
    r.addHeader("X-Actor-Role", roles);
    return r;
  }

  private static String outcome(Runnable call) {
    try {
      call.run();
      return "ok";
    } catch (ApiProblem e) {
      return e.status().value() + " " + e.code();
    } catch (ResponseStatusException e) {
      return String.valueOf(e.getStatusCode().value());
    }
  }

  @Test
  void viewingDraftingAndApprovingNeedTheirOwnPermissions() {
    when(repo.findById("RES-V1")).thenReturn(Optional.of(new ChecklistRecord(inReview)));
    when(repo.findAll()).thenReturn(List.of(new ChecklistRecord(inReview)));
    when(repo.saveAndFlush(any())).thenAnswer(i -> i.getArgument(0));

    assertThat(outcome(() -> controller.list(as("i1", "inspector")))).isEqualTo("403 forbidden");
    assertThat(outcome(() -> controller.list(as("o1", "operations")))).isEqualTo("ok");
    assertThat(outcome(() -> controller.submit("RES-V1", as("q1", "qa")))).isEqualTo("403");
    // Platform admins draft; approval needs an engineer reviewer (checklists.approve), and never the author.
    assertThat(outcome(() -> controller.approve("RES-V1", as("admin-1", "platform_admin")))).isEqualTo("403");
    assertThat(outcome(() -> controller.approve("RES-V1", as("admin-1", "inspector_lead")))).isEqualTo("409 conflict");
    assertThat(outcome(() -> controller.approve("RES-V1", as("lead-1", "inspector_lead")))).isEqualTo("ok");
  }
}
