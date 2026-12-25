package com.pi.inspection.payments;

import com.pi.inspection.domain.PaymentRules;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Locale;
import java.util.stream.Collectors;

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

  /** One record per payment: the provider's payment id, or job, kind, method and reference for a manual one (recordId in the monolith). */
  public static String idFor(String... parts) {
    String text = Arrays.stream(parts).map(p -> p.trim().toLowerCase(Locale.ROOT)).collect(Collectors.joining("|"));
    try {
      return "PAY-" + HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))).substring(0, 32);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** What the payment rules read. */
  PaymentRules.Moved moved() {
    return new PaymentRules.Moved(kind.equals("PAYMENT"), amountInr);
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
