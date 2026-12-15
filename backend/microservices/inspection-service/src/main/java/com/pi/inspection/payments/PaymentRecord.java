package com.pi.inspection.payments;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

/** A payment received or refund paid, with the method and reference (PaymentRecord in the monolith). Never edited. */
@Entity
@Table(name = "payments")
public class PaymentRecord {
  @Id private String id;
  @Column(name = "job_id", nullable = false) private String jobId;
  @Column(nullable = false) private String kind;
  @Column(name = "amount_inr", nullable = false) private int amountInr;
  @Column(nullable = false) private String method;
  @Column(nullable = false) private String reference;
  @Column(nullable = false) private String note;
  @Column(name = "recorded_at", nullable = false) private OffsetDateTime recordedAt;
  @Column(name = "recorded_by", nullable = false) private String recordedBy;

  protected PaymentRecord() {}

  public PaymentRecord(String id, String jobId, String kind, int amountInr, String method, String reference, String note, OffsetDateTime recordedAt,
      String recordedBy) {
    this.id = id;
    this.jobId = jobId;
    this.kind = kind;
    this.amountInr = amountInr;
    this.method = method;
    this.reference = reference;
    this.note = note;
    this.recordedAt = recordedAt;
    this.recordedBy = recordedBy;
  }

  public String getId() { return id; }
  public String getJobId() { return jobId; }
  public String getKind() { return kind; }
  public int getAmountInr() { return amountInr; }
  public String getMethod() { return method; }
  public String getReference() { return reference; }
  public String getNote() { return note; }
  public OffsetDateTime getRecordedAt() { return recordedAt; }
  public String getRecordedBy() { return recordedBy; }
}
