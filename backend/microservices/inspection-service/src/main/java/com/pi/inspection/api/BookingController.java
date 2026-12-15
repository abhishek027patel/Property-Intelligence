package com.pi.inspection.api;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.PricingSettings;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import com.pi.inspection.security.Actor;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Customer booking (OpenAPI: requestInspection). */
@RestController
public class BookingController {
  private final BookingService service;
  private final PricingSettings pricing;
  private final boolean onlinePayments;

  public BookingController(BookingService service, PricingSettings pricing, @Value("${app.payments.provider:}") String paymentProvider) {
    this.service = service;
    this.pricing = pricing;
    this.onlinePayments = !paymentProvider.isBlank();
  }

  /** The price at the customer's property (city price, offer, coupon): OpenAPI quoteInspection. */
  @GetMapping("/v1/properties/{propertyId}/quote")
  public Map<String, Object> quote(@PathVariable String propertyId, @RequestParam(defaultValue = "") String product,
      @RequestParam(required = false) String coupon, HttpServletRequest request) {
    Actor customer = Actor.from(request).requireRole("customer");
    return service.quoteFor(propertyId, product.length() > 60 ? product.substring(0, 60) : product,
        coupon == null || coupon.isBlank() ? null : coupon.substring(0, Math.min(coupon.length(), 20)), customer);
  }

  @PostMapping("/v1/properties/{propertyId}/inspection-requests")
  @ResponseStatus(HttpStatus.CREATED)
  public CustomerJob book(@PathVariable String propertyId, @Valid @RequestBody BookingRequest body, HttpServletRequest request) {
    Actor customer = Actor.from(request).requireRole("customer");
    InspectionJob job = service.book(propertyId, body, customer);
    AuditDetail.describe("Inspection requested", "job", job.getId(), null, AuditDetail.fields("propertyId", propertyId, "product", job.getProduct(),
        "priceInr", job.getPriceInr(), "listPriceInr", job.getListPriceInr(), "offer", job.getOfferCode() != null ? job.getOfferCode() : job.getOfferLabel()));
    return CustomerJob.from(job, onlinePayments && pricing.current().features().onlinePayments());
  }
}
