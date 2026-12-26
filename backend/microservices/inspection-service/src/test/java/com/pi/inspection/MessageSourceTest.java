package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.pi.inspection.api.MessageSourceController;
import com.pi.inspection.api.MessageSourceController.About;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.InspectorProfileRepository;
import com.pi.inspection.security.InternalToken;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** What notification-service may ask about people: only with the internal token, and only who can still be written to. */
class MessageSourceTest {
  private final InspectionJobRepository jobs = mock(InspectionJobRepository.class);
  private final MessageSourceController source = new MessageSourceController(jobs, mock(InspectorProfileRepository.class), new InternalToken("secret"));

  private static InspectionJob booking(String name, String email) {
    InspectionJob job = mock(InspectionJob.class);
    when(job.getCustomerName()).thenReturn(name);
    when(job.getCustomerEmail()).thenReturn(email);
    return job;
  }

  @Test
  void refusedWithoutTheInternalToken() {
    assertThatThrownBy(() -> source.job(new About("JOB-1"), "wrong")).isInstanceOf(ResponseStatusException.class);
    assertThatThrownBy(() -> source.customer(new About("c"), null)).isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void theLatestAddressTheCustomerGave() {
    List<InspectionJob> booked = List.of(booking("Asha", "old@example.test"), booking("Asha Verma", "new@example.test"), booking("Asha Verma", null));
    when(jobs.findByCustomerIdOrderByRequestedAtAsc("c")).thenReturn(booked);
    assertThat(source.customer(new About("c"), "secret")).isEqualTo(Map.of("name", "Asha Verma", "email", "new@example.test"));
  }

  @Test
  void nobodyToWriteToAfterADeletion() {
    List<InspectionJob> erased = List.of(booking("Deleted customer", null));
    when(jobs.findByCustomerIdOrderByRequestedAtAsc("deleted:DEL-1")).thenReturn(erased);
    when(jobs.findById("JOB-9")).thenReturn(Optional.empty());
    assertThatThrownBy(() -> source.customer(new About("deleted:DEL-1"), "secret")).isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(404));
    assertThatThrownBy(() -> source.job(new About("JOB-9"), "secret")).isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(404));
  }
}
