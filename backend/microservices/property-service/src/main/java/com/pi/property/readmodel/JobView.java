package com.pi.property.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

/** What the customer may see about a job, copied from inspection-service events: never internal notes, QA or audit. */
@Entity
@Table(name = "job_view")
public class JobView {
  @Id @Column(name = "job_id") private String jobId;
  @Column(name = "property_id", nullable = false) private String propertyId;
  @Column(nullable = false) private String product;
  @Column(name = "price_inr", nullable = false) private int priceInr;
  @Column(nullable = false) private String status;
  @Column(nullable = false) private String payment;
  @Column(name = "requested_at", nullable = false) private OffsetDateTime requestedAt;
  @Column(name = "scheduled_at") private OffsetDateTime scheduledAt;
  @Column(name = "updated_at", nullable = false) private OffsetDateTime updatedAt;

  protected JobView() {}

  public JobView(String jobId) {
    this.jobId = jobId;
  }

  public void update(String propertyId, String product, int priceInr, String status, String payment, OffsetDateTime requestedAt,
      OffsetDateTime scheduledAt, OffsetDateTime updatedAt) {
    this.propertyId = propertyId;
    this.product = product;
    this.priceInr = priceInr;
    this.status = status;
    this.payment = payment;
    this.requestedAt = requestedAt;
    this.scheduledAt = scheduledAt;
    this.updatedAt = updatedAt;
  }

  public void moveTo(String keptId) { this.propertyId = keptId; }
  public String getJobId() { return jobId; }
  public String getPropertyId() { return propertyId; }
  public String getProduct() { return product; }
  public int getPriceInr() { return priceInr; }
  public String getStatus() { return status; }
  public String getPayment() { return payment; }
  public OffsetDateTime getRequestedAt() { return requestedAt; }
  public OffsetDateTime getScheduledAt() { return scheduledAt; }
}
