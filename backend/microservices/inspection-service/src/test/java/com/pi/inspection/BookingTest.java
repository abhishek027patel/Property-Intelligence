package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.BookingRequest;
import com.pi.inspection.api.BookingService;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import com.pi.inspection.readmodel.ConsentView;
import com.pi.inspection.readmodel.ConsentViewRepository;
import com.pi.inspection.readmodel.PolicyView;
import com.pi.inspection.readmodel.PolicyViewRepository;
import com.pi.inspection.readmodel.ProductView;
import com.pi.inspection.readmodel.ProductViewRepository;
import com.pi.inspection.readmodel.PropertyView;
import com.pi.inspection.readmodel.PropertyViewRepository;
import com.pi.inspection.readmodel.UpstreamEventsListener;
import com.pi.inspection.security.Actor;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** Booking rules: the same cases as the monolith's customer API tests. */
class BookingTest {
  private final InspectionJobRepository jobs = mock(InspectionJobRepository.class);
  private final PropertyViewRepository properties = mock(PropertyViewRepository.class);
  private final PolicyViewRepository policies = mock(PolicyViewRepository.class);
  private final ProductViewRepository products = mock(ProductViewRepository.class);
  private final ConsentViewRepository consents = mock(ConsentViewRepository.class);
  private final OutboxRepository outbox = mock(OutboxRepository.class);
  private final ObjectMapper mapper = new ObjectMapper();
  private final BookingService service = new BookingService(jobs, properties, policies, products, consents, outbox, mapper);
  private final Actor alice = new Actor("alice", "Alice", "alice@example.test", List.of("customer"));
  private final PolicyView v1 = new PolicyView("v1", "v1");

  @BeforeEach
  void setUp() {
    when(properties.findById("P1")).thenReturn(Optional.of(new PropertyView("P1", "2 BHK Apartment", "Indore", "Flat 1", "Apartment", "alice")));
    when(policies.findById(PolicyView.ID)).thenReturn(Optional.of(v1));
    when(consents.findById("alice")).thenReturn(Optional.of(new ConsentView("alice", true, "v1", "v1", OffsetDateTime.now())));
    when(products.findById("Inspection + Report")).thenReturn(Optional.of(new ProductView("Inspection + Report", 14900, true)));
    when(products.findById("Digital Review")).thenReturn(Optional.of(new ProductView("Digital Review", 4900, false)));
    when(jobs.findByPropertyIdAndStatusIn(eq("P1"), any())).thenReturn(List.of());
    when(jobs.save(any())).thenAnswer(i -> i.getArgument(0));
  }

  private static BookingRequest booking(String product, String phone, Boolean whatsapp, Boolean accept) {
    return new BookingRequest(product, " Gate code 4 ", "Watchman", List.of(LocalDate.parse("2026-12-20")), phone, whatsapp, accept);
  }

  private static String code(Runnable call) {
    try {
      call.run();
      return "ok";
    } catch (ApiProblem e) {
      return e.code();
    }
  }

  @Test
  void onlyTheOwnerCanBook() {
    Actor bob = new Actor("bob", "Bob", null, List.of("customer"));
    assertThat(code(() -> service.book("P1", booking("Inspection + Report", null, null, null), bob))).isEqualTo("not-found");
    assertThat(code(() -> service.book("P404", booking("Inspection + Report", null, null, null), alice))).isEqualTo("not-found");
  }

  @Test
  void aNewTermsVersionMustBeAcceptedAndIsRecordedForPrivacy() {
    when(policies.findById(PolicyView.ID)).thenReturn(Optional.of(new PolicyView("v2", "v1")));
    assertThat(code(() -> service.book("P1", booking("Inspection + Report", null, null, false), alice))).isEqualTo("policies-not-accepted");
    verify(jobs, never()).save(any());

    assertThat(code(() -> service.book("P1", booking("Inspection + Report", null, null, true), alice))).isEqualTo("ok");
    ArgumentCaptor<OutboxEvent> events = ArgumentCaptor.forClass(OutboxEvent.class);
    verify(outbox, org.mockito.Mockito.times(2)).save(events.capture());
    assertThat(events.getAllValues()).extracting(OutboxEvent::getEventType).containsExactly("PoliciesAccepted", "InspectionRequested");
    assertThat(events.getAllValues().get(0).getPayload()).contains("\"termsVersion\":\"v2\"");
  }

  @Test
  void oneOpenJobPerPropertyAndOnlyAvailableProducts() {
    InspectionJob open = mock(InspectionJob.class);
    when(open.getId()).thenReturn("JOB-1");
    when(jobs.findByPropertyIdAndStatusIn(eq("P1"), any())).thenReturn(List.of(open));
    assertThat(code(() -> service.book("P1", booking("Inspection + Report", null, null, null), alice))).isEqualTo("conflict");

    when(jobs.findByPropertyIdAndStatusIn(eq("P1"), any())).thenReturn(List.of());
    assertThat(code(() -> service.book("P1", booking("Digital Review", null, null, null), alice))).isEqualTo("product-unavailable");
  }

  @Test
  void theJobKeepsTheCurrentPriceAndTheCustomersChoices() {
    InspectionJob job = service.book("P1", booking("Inspection + Report", "98765 43210", true, null), alice);
    assertThat(job.getPriceInr()).isEqualTo(14900);
    assertThat(job.getCustomerPhone()).isEqualTo("+919876543210");
    assertThat(job.isWhatsappOptIn()).isTrue();
    assertThat(job.getCustomerNotes()).isEqualTo("Gate code 4\nPreferred dates: 2026-12-20");
    assertThat(job.getStatus().name()).isEqualTo("REQUESTED");
    assertThat(job.getPayment().name()).isEqualTo("PENDING");
    assertThat(job.getId()).matches("JOB-\\d{5,6}");

    // No phone, no WhatsApp, even if ticked.
    when(jobs.findByPropertyIdAndStatusIn(eq("P1"), any())).thenReturn(List.of());
    assertThat(service.book("P1", booking("Inspection + Report", null, true, null), alice).isWhatsappOptIn()).isFalse();
  }

  @Test
  void copiesFollowUpstreamEventsAndIgnoreLateOlderConsent() throws Exception {
    var listener = new UpstreamEventsListener(properties, policies, products, consents, mock(com.pi.inspection.readmodel.EvidenceViewRepository.class), jobs, mapper);
    listener.apply(mapper.readTree("""
        {"eventType":"PropertyCreated","payload":{"propertyId":"P2","title":"Villa","location":"Pune","address":"Plot 4","createdBy":"carol"}}"""));
    ArgumentCaptor<PropertyView> property = ArgumentCaptor.forClass(PropertyView.class);
    verify(properties).save(property.capture());
    assertThat(property.getValue().getCreatedBy()).isEqualTo("carol");
    assertThat(property.getValue().getAddress()).isEqualTo("Plot 4");

    when(consents.findById("alice")).thenReturn(Optional.of(new ConsentView("alice", true, "v1", "v1", OffsetDateTime.parse("2026-12-10T10:00:00Z"))));
    listener.apply(mapper.readTree("""
        {"eventType":"ConsentRecorded","payload":{"customerId":"alice","purpose":"service","granted":false,"termsVersion":"v0",
         "privacyNoticeVersion":"v0","at":"2026-12-01T10:00:00Z"}}"""));
    verify(consents, never()).save(any());
    assertThat(ConsentView.needsAcceptance(null, v1)).isTrue();
  }
}
