package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.pi.property.api.AdminPropertyController;
import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.outbox.OutboxEvent;
import com.pi.property.outbox.OutboxRepository;
import com.pi.property.readmodel.CaseViewRepository;
import com.pi.property.readmodel.DocumentViewRepository;
import com.pi.property.readmodel.JobView;
import com.pi.property.readmodel.JobViewRepository;
import com.pi.property.readmodel.WorkspaceRepository;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** Merging duplicates (SSOT 140.4): only one customer's records, never a duplicate that already has a delivered report. */
class MergeTest {
  private static final OffsetDateTime T = OffsetDateTime.parse("2026-01-10T09:00:00+05:30");
  private final PropertyRepository properties = mock(PropertyRepository.class);
  private final JobViewRepository jobs = mock(JobViewRepository.class);
  private final DocumentViewRepository documents = mock(DocumentViewRepository.class);
  private final CaseViewRepository cases = mock(CaseViewRepository.class);
  private final WorkspaceRepository workspaces = mock(WorkspaceRepository.class);
  private final OutboxRepository outbox = mock(OutboxRepository.class);
  private final AdminPropertyController controller =
      new AdminPropertyController(properties, jobs, documents, cases, workspaces, mock(com.pi.property.readmodel.PartnerViewRepository.class), outbox, mock(com.pi.property.passport.PassportService.class),
          mock(com.pi.property.decision.DecisionService.class), new ObjectMapper());
  private Property dup;

  private static Property property(String id, String owner) {
    return new Property(id, "2 BHK Apartment", "Apartment", "Indore", "Flat 1, Test Residency", "address", "Considering purchase", "2", null, owner, T, T);
  }

  private static MockHttpServletRequest as(String roles) {
    MockHttpServletRequest r = new MockHttpServletRequest();
    r.addHeader("X-Actor-Id", "staff-1");
    r.addHeader("X-Actor-Role", roles);
    return r;
  }

  private String outcome(String from, String into, String roles) {
    try {
      var result = controller.merge(from, new AdminPropertyController.MergeRequest(into), as(roles));
      return "merged, moved " + result.jobsMoved();
    } catch (ResponseStatusException e) {
      return String.valueOf(e.getStatusCode().value());
    } catch (RuntimeException e) {
      return e.getMessage();
    }
  }

  @BeforeEach
  void setUp() {
    dup = property("P2", "alice");
    when(properties.findById("P1")).thenReturn(Optional.of(property("P1", "alice")));
    when(properties.findById("P2")).thenReturn(Optional.of(dup));
    when(properties.findById("P3")).thenReturn(Optional.of(property("P3", "bob")));
    JobView job = new JobView("JOB-1");
    job.update("P2", "Inspection + Report", 14900, "REQUESTED", "PENDING", T, null, T);
    when(jobs.findByPropertyIdOrderByRequestedAtDesc("P2")).thenReturn(List.of(job));
  }

  @Test
  void onlyStaffWhoCanMerge() {
    assertThat(outcome("P2", "P1", "qa")).isEqualTo("403");
  }

  @Test
  void neverAcrossCustomersOrAwayFromADeliveredReport() {
    assertThat(outcome("P3", "P1", "operations")).startsWith("These belong to different customers");
    when(workspaces.existsById("P2")).thenReturn(true);
    assertThat(outcome("P2", "P1", "operations")).startsWith("The duplicate already has a delivered report");
    verify(outbox, never()).save(any());
  }

  @Test
  void jobsMoveAndTheOtherServicesAreTold() {
    assertThat(outcome("P2", "P1", "operations")).isEqualTo("merged, moved 1");
    assertThat(dup.getMergedInto()).isEqualTo("P1");
    ArgumentCaptor<OutboxEvent> event = ArgumentCaptor.forClass(OutboxEvent.class);
    verify(outbox).save(event.capture());
    assertThat(event.getValue().getEventType()).isEqualTo("PropertiesMerged");
    assertThat(event.getValue().getPayload()).contains("\"into\":\"P1\"");
  }
}
