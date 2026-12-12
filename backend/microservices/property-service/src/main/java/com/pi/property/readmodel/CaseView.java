package com.pi.property.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

/** A support case as the staff property page shows it (copied from SupportCaseChanged; messages stay with support). */
@Entity
@Table(name = "case_view")
public class CaseView {
  @Id private String id;
  @Column(name = "property_id", nullable = false) private String propertyId;
  @Column(nullable = false) private String subject;
  @Column(nullable = false) private String kind;
  @Column(nullable = false) private String status;
  @Column(name = "updated_at", nullable = false) private OffsetDateTime updatedAt;

  protected CaseView() {}

  public CaseView(String id, String propertyId, String subject, String kind, String status, OffsetDateTime updatedAt) {
    this.id = id;
    this.propertyId = propertyId;
    this.subject = subject;
    this.kind = kind;
    this.status = status;
    this.updatedAt = updatedAt;
  }

  public void moveTo(String keptId) { this.propertyId = keptId; }
  public String getId() { return id; }
  public String getPropertyId() { return propertyId; }
  public String getSubject() { return subject; }
  public String getKind() { return kind; }
  public String getStatus() { return status; }
}
