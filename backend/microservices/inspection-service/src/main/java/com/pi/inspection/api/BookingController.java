package com.pi.inspection.api;

import com.pi.inspection.audit.AuditDetail;
import com.pi.inspection.domain.InspectionJob;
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
  private final boolean onlinePayments;

  public BookingController(BookingService service, @Value("${app.payments.provider:}") String paymentProvider) {
    this.service = service;
    this.onlinePayments = !paymentProvider.isBlank();
  }

  @PostMapping("/v1/properties/{propertyId}/inspection-requests")
  @ResponseStatus(HttpStatus.CREATED)
  public CustomerJob book(@PathVariable String propertyId, @Valid @RequestBody BookingRequest body, HttpServletRequest request) {
    Actor customer = Actor.from(request).requireRole("customer");
    InspectionJob job = service.book(propertyId, body, customer);
    AuditDetail.describe("Inspection requested", "job", job.getId(), null, AuditDetail.fields("propertyId", propertyId, "product", body.product()));
    return CustomerJob.from(job, onlinePayments);
  }
}
