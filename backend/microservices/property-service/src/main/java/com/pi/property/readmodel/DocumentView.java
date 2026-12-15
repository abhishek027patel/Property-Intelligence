package com.pi.property.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A stored customer document as the staff property page shows it (copied from DocumentChanged). */
@Entity
@Table(name = "document_view")
public class DocumentView {
  @Id private String id;
  @Column(name = "property_id", nullable = false) private String propertyId;
  @Column(nullable = false) private String type;
  @Column(nullable = false) private String status;
  private String reviewer;
  /** The customer-facing shape (toPropertyDocument), as document-service sends it. */
  @JdbcTypeCode(SqlTypes.JSON) @Column(name = "customer_view", columnDefinition = "jsonb") private String customerView;
  @Column(name = "updated_at", nullable = false) private OffsetDateTime updatedAt;

  protected DocumentView() {}

  public DocumentView(String id, String propertyId, String type, String status, String reviewer, String customerView, OffsetDateTime updatedAt) {
    this.customerView = customerView;
    this.id = id;
    this.propertyId = propertyId;
    this.type = type;
    this.status = status;
    this.reviewer = reviewer;
    this.updatedAt = updatedAt;
  }

  public void moveTo(String keptId) { this.propertyId = keptId; }
  public String getId() { return id; }
  public String getPropertyId() { return propertyId; }
  public String getType() { return type; }
  public String getStatus() { return status; }
  public String getReviewer() { return reviewer; }
  public String getCustomerView() { return customerView; }
}
