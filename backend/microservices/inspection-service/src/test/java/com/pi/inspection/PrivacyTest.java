package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.pi.inspection.api.PrivacyController;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.payments.PaymentRecordRepository;
import com.pi.inspection.readmodel.ConsentViewRepository;
import com.pi.inspection.readmodel.PropertyView;
import com.pi.inspection.readmodel.PropertyViewRepository;
import com.pi.inspection.security.InternalToken;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** This service's part of account deletion (SSOT 59): bookings anonymised, copies unlinked, only for internal callers. */
class PrivacyTest {
  private final InspectionJobRepository jobs = mock(InspectionJobRepository.class);
  private final PaymentRecordRepository payments = mock(PaymentRecordRepository.class);
  private final PropertyViewRepository properties = mock(PropertyViewRepository.class);
  private final ConsentViewRepository consents = mock(ConsentViewRepository.class);

  private PrivacyController controller(String token) {
    return new PrivacyController(jobs, payments, properties, consents, mock(com.pi.inspection.domain.ReportRecordRepository.class), new InternalToken(token));
  }

  @Test
  void refusedWithoutTheInternalToken() {
    assertThatThrownBy(() -> controller("").export("cust-1", "anything"))
        .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(503));
    assertThatThrownBy(() -> controller("secret").export("cust-1", "wrong"))
        .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(403));
    assertThatThrownBy(() -> controller("secret").erase("cust-1", new PrivacyController.EraseRequest("DEL-ABCDEF12"), null))
        .isInstanceOf(ResponseStatusException.class);
    verify(jobs, never()).saveAll(org.mockito.ArgumentMatchers.anyList());
  }

  @Test
  void exportListsWhatTheDeletionPlanNeeds() {
    InspectionJob job = mock(InspectionJob.class);
    when(job.getId()).thenReturn("JOB-1");
    when(job.getStatus()).thenReturn(JobStatus.DELIVERED);
    when(job.getPayment()).thenReturn(PaymentStatus.PAID);
    when(jobs.findByCustomerIdOrderByRequestedAtAsc("cust-1")).thenReturn(List.of(job));
    Map<String, Object> part = controller("secret").export("cust-1", "secret");
    assertThat(part.get("jobs")).isEqualTo(List.of(Map.of("id", "JOB-1", "customerId", "cust-1", "status", "DELIVERED", "payment", "PAID")));
    assertThat((List<?>) part.get("bookings")).hasSize(1);
  }

  @Test
  void theContactOfAnAcceptedQuoteComesFromTheLatestBookingThatHasOne() {
    InspectionJob first = mock(InspectionJob.class), last = mock(InspectionJob.class), elsewhere = mock(InspectionJob.class);
    when(first.getPropertyId()).thenReturn("P1");
    when(first.getCustomerPhone()).thenReturn("+919800000001");
    when(first.getCustomerEmail()).thenReturn("old@example.test");
    when(last.getPropertyId()).thenReturn("P1");
    when(last.getCustomerEmail()).thenReturn("new@example.test");
    when(elsewhere.getPropertyId()).thenReturn("P2");
    when(jobs.findByCustomerIdOrderByRequestedAtAsc("cust-1")).thenReturn(List.of(first, last, elsewhere));
    assertThat(controller("secret").contact("cust-1", "P1", "secret")).isEqualTo(new PrivacyController.Contact("+919800000001", "new@example.test"));
    assertThat(controller("secret").contact("cust-1", "P3", "secret")).isEqualTo(new PrivacyController.Contact(null, null));
    assertThatThrownBy(() -> controller("secret").contact("cust-1", "P1", null)).isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void eraseAnonymisesBookingsAndUnlinksTheCopies() {
    InspectionJob job = mock(InspectionJob.class);
    PropertyView owned = mock(PropertyView.class);
    when(jobs.findByCustomerIdOrderByRequestedAtAsc("cust-1")).thenReturn(List.of(job));
    when(properties.findByCreatedBy("cust-1")).thenReturn(List.of(owned));
    when(consents.findById("cust-1")).thenReturn(Optional.empty());
    Map<String, Object> result = controller("secret").erase("cust-1", new PrivacyController.EraseRequest("DEL-ABCDEF12"), "secret");
    assertThat(result).containsEntry("jobsAnonymised", 1);
    verify(job).anonymise("deleted:DEL-ABCDEF12");
    verify(owned).unlinkCustomer("deleted:DEL-ABCDEF12");
  }

  @Test
  void integrationsShowTheProviderWithoutSecrets() {
    var controller = new com.pi.inspection.payments.IntegrationsController(new com.pi.inspection.payments.PaymentGateway.NotConfigured(), new InternalToken("secret"));
    assertThat(controller.integrations("secret")).singleElement()
        .satisfies(row -> assertThat(row).containsEntry("provider", "none").containsEntry("configured", false));
    assertThatThrownBy(() -> controller.integrations(null)).isInstanceOf(ResponseStatusException.class);
  }
}
