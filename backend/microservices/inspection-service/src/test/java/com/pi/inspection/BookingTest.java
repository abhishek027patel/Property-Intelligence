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

import tools.jackson.databind.ObjectMapper;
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
  private final com.pi.inspection.readmodel.PricingViewRepository pricingViews = mock(com.pi.inspection.readmodel.PricingViewRepository.class);
  private final BookingService service = new BookingService(jobs, new com.pi.inspection.readmodel.PropertySource(properties, "", "", mapper), policies, new com.pi.inspection.domain.PricingSettings(pricingViews, mapper),
      consents, outbox, mapper);

  /** The pricing copy as SettingsChanged last sent it. */
  private void pricing(String json) {
    when(pricingViews.findById(com.pi.inspection.readmodel.PricingView.ID)).thenReturn(Optional.of(new com.pi.inspection.readmodel.PricingView(json)));
  }

  private static final String PRICING = """
      {"products":[{"name":"Inspection + Report","siteVisit":true,"priceInr":14900,"cityPrices":[{"city":"Pune","priceInr":16900}],"available":true},
                   {"name":"Digital Review","siteVisit":false,"priceInr":4900,"cityPrices":[],"available":false}],
       "offers":[{"id":"F1","label":"Friends","code":"FRIEND500","kind":"FLAT","value":500,"products":[],"cities":[],"validFrom":null,"validTo":null,"maxUses":1,"active":true}],
       "cities":[],"features":{"bookings":true,"onlinePayments":true,"assistant":true,"documentUploads":true}}""";
  private final Actor alice = new Actor("alice", "Alice", "alice@example.test", List.of("customer"));
  private final PolicyView v1 = new PolicyView("v1", "v1");

  @BeforeEach
  void setUp() {
    when(properties.findById("P1")).thenReturn(Optional.of(new PropertyView("P1", "2 BHK Apartment", "Indore", "Flat 1", "Apartment", "alice")));
    when(policies.findById(PolicyView.ID)).thenReturn(Optional.of(v1));
    when(consents.findById("alice")).thenReturn(Optional.of(new ConsentView("alice", true, "v1", "v1", OffsetDateTime.now())));
    pricing(PRICING);
    when(jobs.findByPropertyIdAndStatusIn(eq("P1"), any())).thenReturn(List.of());
    when(jobs.save(any())).thenAnswer(i -> i.getArgument(0));
  }

  private static BookingRequest booking(String product, String phone, Boolean whatsapp, Boolean accept) {
    return booking(product, phone, whatsapp, accept, null);
  }

  private static BookingRequest booking(String product, String phone, Boolean whatsapp, Boolean accept, String coupon) {
    return new BookingRequest(product, " Gate code 4 ", "Watchman", List.of(LocalDate.parse("2026-12-20")), phone, whatsapp, accept, coupon);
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
  void aCouponIsAppliedOnlyWhenItWorksAndTheJobKeepsTheBreakdown() {
    assertThat(code(() -> service.book("P1", booking("Inspection + Report", null, null, null, "NOPE"), alice))).isEqualTo("coupon-not-applied");
    InspectionJob job = service.book("P1", booking("Inspection + Report", null, null, null, "friend500"), alice);
    assertThat(List.of(job.getListPriceInr(), job.getDiscountInr(), job.getPriceInr())).containsExactly(14900, 500, 14400);
    assertThat(job.getOfferCode()).isEqualTo("FRIEND500");

    // One use only: a second booking that tries it is told so.
    when(jobs.countByOfferIdAndStatusNot(eq("F1"), any())).thenReturn(1L);
    ApiProblem used = org.junit.jupiter.api.Assertions.assertThrows(ApiProblem.class,
        () -> service.book("P1", booking("Inspection + Report", null, null, null, "FRIEND500"), alice));
    assertThat(used.getMessage()).contains("This code has been used up. Remove it to book at ₹14,900.");
  }

  @Test
  void citiesServedAndTheBookingsSwitchAreEnforced() {
    pricing(PRICING.replace("\"cities\":[]", "\"cities\":[\"Pune\"]"));
    ApiProblem notServed = org.junit.jupiter.api.Assertions.assertThrows(ApiProblem.class,
        () -> service.book("P1", booking("Inspection + Report", null, null, null), alice));
    assertThat(notServed.getMessage()).isEqualTo("We do not inspect in Indore yet. We currently serve Pune.");

    pricing(PRICING.replace("\"bookings\":true", "\"bookings\":false"));
    assertThat(code(() -> service.book("P1", booking("Inspection + Report", null, null, null), alice))).isEqualTo("feature-off");
    verify(jobs, never()).save(any());
  }

  @Test
  void theQuoteShowsTheCityPriceForTheOwnerOnly() {
    when(properties.findById("P2")).thenReturn(Optional.of(new PropertyView("P2", "Villa", "Pune", "Plot 2", "Villa", "alice")));
    var q = service.quoteFor("P2", "Inspection + Report", null, alice);
    assertThat(List.of(q.get("listPriceInr"), q.get("priceInr"), q.get("cityServed"), q.get("bookingsOpen"))).containsExactly(16900, 16900, true, true);
    Actor bob = new Actor("bob", "Bob", null, List.of("customer"));
    assertThat(code(() -> service.quoteFor("P2", "Inspection + Report", null, bob))).isEqualTo("not-found");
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
