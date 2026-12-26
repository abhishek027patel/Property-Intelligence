package com.pi.inspection.api;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.Pricing;
import com.pi.inspection.domain.PricingSettings;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.outbox.OutboxEvent;
import com.pi.inspection.outbox.OutboxRepository;
import com.pi.inspection.readmodel.ConsentView;
import com.pi.inspection.readmodel.ConsentViewRepository;
import com.pi.inspection.readmodel.PolicyView;
import com.pi.inspection.readmodel.PolicyViewRepository;
import com.pi.inspection.readmodel.PropertyView;
import com.pi.inspection.readmodel.PropertySource;
import com.pi.inspection.security.Actor;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Booking an inspection (SSOT 33, 84): owner only, current terms accepted, one open job per property. */
@Service
public class BookingService {
  static final EnumSet<JobStatus> OPEN = EnumSet.of(JobStatus.REQUESTED, JobStatus.SCHEDULED, JobStatus.IN_PROGRESS, JobStatus.SUBMITTED,
      JobStatus.QA_REVIEW, JobStatus.APPROVED);
  private static final SecureRandom RANDOM = new SecureRandom();
  /** Offer dates are compared as text in this one UTC form (JavaScript's toISOString). */
  private static final java.time.format.DateTimeFormatter ISO_UTC =
      java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC);

  private final InspectionJobRepository jobs;
  private final PropertySource properties;
  private final PolicyViewRepository policies;
  private final PricingSettings pricing;
  private final ConsentViewRepository consents;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public BookingService(InspectionJobRepository jobs, PropertySource properties, PolicyViewRepository policies,
      PricingSettings pricing, ConsentViewRepository consents, OutboxRepository outbox, ObjectMapper mapper) {
    this.jobs = jobs;
    this.properties = properties;
    this.policies = policies;
    this.pricing = pricing;
    this.consents = consents;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  @Transactional
  public InspectionJob book(String propertyId, BookingRequest body, Actor customer) {
    PropertyView property = properties.find(propertyId).filter(p -> p.getCreatedBy().equals(customer.id()))
        .orElseThrow(() -> ApiProblem.notFound("Property " + propertyId));
    OffsetDateTime now = OffsetDateTime.now();
    Pricing.Settings settings = pricing.current();
    if (!settings.features().bookings()) {
      throw new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "feature-off", "New bookings is switched off", "New bookings are paused for now. Please try again later.");
    }
    if (!Pricing.cityServed(settings.cities(), property.getLocation())) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "city-not-served", "We do not inspect in this city yet",
          "We do not inspect in " + property.getLocation().trim() + " yet. We currently serve " + String.join(", ", settings.cities()) + ".");
    }

    PolicyView current = policies.findById(PolicyView.ID).orElseThrow(() -> new IllegalStateException("Policy versions are not loaded"));
    if (ConsentView.needsAcceptance(consents.findById(customer.id()).orElse(null), current)) {
      if (!body.acceptsPolicies()) {
        throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "policies-not-accepted", "Accept the terms and privacy notice",
            "Please accept the current terms and privacy notice to book an inspection.");
      }
      // Privacy (backoffice) owns consent records: it records this from the event. The local copy updates now.
      consents.save(new ConsentView(customer.id(), true, current.getTermsVersion(), current.getPrivacyNoticeVersion(), now));
      Map<String, Object> accepted = new LinkedHashMap<>();
      accepted.put("customerId", customer.id());
      accepted.put("termsVersion", current.getTermsVersion());
      accepted.put("privacyNoticeVersion", current.getPrivacyNoticeVersion());
      accepted.put("source", "account");
      accepted.put("at", now.toString());
      outbox.save(new OutboxEvent("PoliciesAccepted", customer.id(), json(accepted)));
    }

    // Always in this order, so that two bookings cannot wait for each other.
    jobs.takeTurns("property:" + propertyId);
    settings.offers().stream().filter(o -> o.maxUses() != null).map(o -> "offer:" + o.id()).sorted().forEach(jobs::takeTurns);
    jobs.findByPropertyIdAndStatusIn(propertyId, OPEN).stream().findFirst().ifPresent(open -> {
      throw new ApiProblem(HttpStatus.CONFLICT, "conflict", "Not allowed in the current state",
          "An inspection is already in progress for this property (" + open.getId() + ").");
    });
    Pricing.Quote price = quote(settings, body.product(), property.getLocation(), body.coupon());
    if (price.problem() != null) throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "product-unavailable", "This product is not available right now", price.problem());
    if (price.couponProblem() != null) {
      throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "coupon-not-applied", "The code was not applied",
          price.couponProblem() + " Remove it to book at ₹" + inr(price.priceInr()) + ".");
    }

    String dates = body.dates().stream().map(LocalDate::toString).collect(Collectors.joining(", "));
    String notes = java.util.stream.Stream.of(body.notesOrEmpty(), dates.isEmpty() ? "" : "Preferred dates: " + dates)
        .filter(s -> !s.isEmpty()).collect(Collectors.joining("\n"));
    InspectionJob job = InspectionJob.requested(newJobId(), propertyId, property.getTitle(), property.getLocation(), customer.id(),
        customer.name(), customer.email(), body.e164(), body.whatsapp(), body.accessContactOrEmpty(), price.product(),
        price.priceInr(), notes, now);
    job.applyQuote(price.listPriceInr(), price.discountInr(), price.offer());
    jobs.save(job);
    outbox.save(new OutboxEvent("InspectionRequested", job.getId(), json(JobService.eventPayload(job))));
    return job;
  }

  /** The price at this property for a product, with any offer and the coupon (cancelled bookings do not use up offers). */
  public Pricing.Quote quote(Pricing.Settings settings, String product, String city, String coupon) {
    Map<String, Integer> uses = new java.util.HashMap<>();
    for (Pricing.Offer o : settings.offers()) {
      if (o.maxUses() != null) uses.put(o.id(), (int) jobs.countByOfferIdAndStatusNot(o.id(), JobStatus.CANCELLED));
    }
    return Pricing.quote(settings, uses, product, city, coupon, ISO_UTC.format(java.time.Instant.now()));
  }

  /** The quote for the customer's own property, and whether it can be booked now. */
  public Map<String, Object> quoteFor(String propertyId, String product, String coupon, Actor customer) {
    PropertyView property = properties.find(propertyId).filter(p -> p.getCreatedBy().equals(customer.id()))
        .orElseThrow(() -> ApiProblem.notFound("Property " + propertyId));
    Pricing.Settings settings = pricing.current();
    Pricing.Quote price = quote(settings, product, property.getLocation(), coupon);
    if (price.problem() != null) throw new ApiProblem(HttpStatus.UNPROCESSABLE_CONTENT, "product-unavailable", "This product is not available right now", price.problem());
    Map<String, Object> view = Pricing.view(price);
    view.put("cityServed", Pricing.cityServed(settings.cities(), property.getLocation()));
    view.put("bookingsOpen", settings.features().bookings());
    return view;
  }

  /** Indian digit grouping, as the monolith's toLocaleString("en-IN"). */
  static String inr(int amount) {
    return java.text.NumberFormat.getIntegerInstance(java.util.Locale.forLanguageTag("en-IN")).format(amount);
  }

  private String newJobId() {
    for (int i = 0; i < 20; i++) {
      String id = "JOB-" + (10_000 + RANDOM.nextInt(990_000));
      if (!jobs.existsById(id)) return id;
    }
    throw new IllegalStateException("Could not allocate a job id");
  }

  private String json(Map<String, Object> payload) {
    try {
      return mapper.writeValueAsString(payload);
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }
}
