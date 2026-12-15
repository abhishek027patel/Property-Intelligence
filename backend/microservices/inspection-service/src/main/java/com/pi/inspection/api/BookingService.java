package com.pi.inspection.api;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobState.JobStatus;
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

  private final InspectionJobRepository jobs;
  private final PropertyViewRepository properties;
  private final PolicyViewRepository policies;
  private final ProductViewRepository products;
  private final ConsentViewRepository consents;
  private final OutboxRepository outbox;
  private final ObjectMapper mapper;

  public BookingService(InspectionJobRepository jobs, PropertyViewRepository properties, PolicyViewRepository policies,
      ProductViewRepository products, ConsentViewRepository consents, OutboxRepository outbox, ObjectMapper mapper) {
    this.jobs = jobs;
    this.properties = properties;
    this.policies = policies;
    this.products = products;
    this.consents = consents;
    this.outbox = outbox;
    this.mapper = mapper;
  }

  @Transactional
  public InspectionJob book(String propertyId, BookingRequest body, Actor customer) {
    PropertyView property = properties.findById(propertyId).filter(p -> p.getCreatedBy().equals(customer.id()))
        .orElseThrow(() -> ApiProblem.notFound("Property " + propertyId));
    OffsetDateTime now = OffsetDateTime.now();

    PolicyView current = policies.findById(PolicyView.ID).orElseThrow(() -> new IllegalStateException("Policy versions are not loaded"));
    if (ConsentView.needsAcceptance(consents.findById(customer.id()).orElse(null), current)) {
      if (!body.acceptsPolicies()) {
        throw new ApiProblem(HttpStatus.UNPROCESSABLE_ENTITY, "policies-not-accepted", "Accept the terms and privacy notice",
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

    jobs.findByPropertyIdAndStatusIn(propertyId, OPEN).stream().findFirst().ifPresent(open -> {
      throw new ApiProblem(HttpStatus.CONFLICT, "conflict", "Conflict",
          "An inspection is already in progress for this property (" + open.getId() + ").");
    });
    ProductView product = products.findById(body.product()).filter(ProductView::isAvailable)
        .orElseThrow(() -> new ApiProblem(HttpStatus.UNPROCESSABLE_ENTITY, "product-unavailable", "This product is not available right now", null));

    String dates = body.dates().stream().map(LocalDate::toString).collect(Collectors.joining(", "));
    String notes = java.util.stream.Stream.of(body.notesOrEmpty(), dates.isEmpty() ? "" : "Preferred dates: " + dates)
        .filter(s -> !s.isEmpty()).collect(Collectors.joining("\n"));
    InspectionJob job = InspectionJob.requested(newJobId(), propertyId, property.getTitle(), property.getLocation(), customer.id(),
        customer.name(), customer.email(), body.e164(), body.whatsapp(), body.accessContactOrEmpty(), product.getName(),
        product.getPriceInr(), notes, now);
    jobs.save(job);
    outbox.save(new OutboxEvent("InspectionRequested", job.getId(), json(JobService.eventPayload(job))));
    return job;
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
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }
}
