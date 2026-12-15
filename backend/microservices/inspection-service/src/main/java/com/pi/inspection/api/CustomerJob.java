package com.pi.inspection.api;

import com.pi.inspection.domain.InspectionJob;
import java.time.OffsetDateTime;

/** What the customer sees about a job (same shape as the monolith and property-service): never notes, QA or audit. */
public record CustomerJob(String id, String product, int priceInr, int listPriceInr, int discountInr, String offer, String status, String payment,
    OffsetDateTime requestedAt, OffsetDateTime scheduledAt, boolean payOnline) {
  /** {@code onlinePayments}: a payment provider is configured and the switch is on. */
  public static CustomerJob from(InspectionJob j, boolean onlinePayments) {
    return new CustomerJob(j.getId(), j.getProduct(), j.getPriceInr(), j.getListPriceInr(), j.getDiscountInr(), j.getOfferLabel(), j.getStatus().name(),
        j.getPayment().name(), j.getRequestedAt(),
        j.getScheduledAt(), onlinePayments && j.getPayment().name().equals("PENDING") && !j.getStatus().name().equals("CANCELLED"));
  }
}
