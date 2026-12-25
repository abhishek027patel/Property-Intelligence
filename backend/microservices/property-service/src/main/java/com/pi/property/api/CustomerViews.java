package com.pi.property.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.pi.property.domain.ExpectedDocuments;
import com.pi.property.domain.Property;
import com.pi.property.readmodel.JobView;
import java.time.OffsetDateTime;
import java.util.List;

/** Response shapes shared with the monolith (customer-module.ts), so the frontends see no difference after cut-over. */
public final class CustomerViews {
  private CustomerViews() {}

  /** A job as the customer sees it: status and payment, never internal notes, QA or audit. */
  public record CustomerJob(String id, String product, int priceInr, int listPriceInr, int discountInr, String offer, String status, String payment,
      OffsetDateTime requestedAt, OffsetDateTime scheduledAt, boolean payOnline) {
    /** {@code onlinePayments}: a payment provider is configured and the switch is on. */
    static CustomerJob from(JobView j, boolean onlinePayments) {
      return new CustomerJob(j.getJobId(), j.getProduct(), j.getPriceInr(), j.getListPriceInr(), j.getDiscountInr(), j.getOfferLabel(), j.getStatus(),
          j.getPayment(), j.getRequestedAt(),
          j.getScheduledAt(), onlinePayments && "PENDING".equals(j.getPayment()) && !"CANCELLED".equals(j.getStatus()));
    }
  }

  /** GET /v1/me/properties item. */
  public record MyProperty(String id, String title, String location, String type, OffsetDateTime createdAt, boolean reportAvailable,
      List<ExpectedDocuments.Expected> missingDocuments, List<CustomerJob> jobs) {}

  /** GET /v1/properties/{id}: the record without who created it or when consent was given. */
  public record PropertyDetail(String id, String title, String location, String type, String source, String sourceMode, String intent,
      String bedrooms, String area, OffsetDateTime createdAt, @JsonInclude(JsonInclude.Include.NON_NULL) String mergedInto,
      boolean reportAvailable, List<CustomerJob> jobs) {
    static PropertyDetail from(Property p, boolean reportAvailable, List<CustomerJob> jobs) {
      return new PropertyDetail(p.getId(), p.getTitle(), p.getLocation(), p.getType(), p.getSource(), p.getSourceMode(), p.getIntent(),
          p.getBedrooms(), p.getArea(), p.getCreatedAt(), p.getMergedInto(), reportAvailable, jobs);
    }
  }
}
