package com.pi.property.domain;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.OffsetDateTime;

/** Property aggregate. Owns identity and intake facts only — not condition, findings or documents. */
@Entity
@Table(name = "properties")
public class Property {
  @Id private String id;
  @Column(nullable = false) private String title;
  @Column(nullable = false) private String type;
  @Column(nullable = false) private String location;
  @Column(nullable = false) private String source;
  @Column(name = "source_mode", nullable = false) private String sourceMode;
  @Column(nullable = false) private String intent;
  private String bedrooms;
  private String area;
  @Column(name = "created_by", nullable = false) private String createdBy;
  @Column(name = "created_at", nullable = false) private OffsetDateTime createdAt;
  @Column(name = "consent_accepted_at", nullable = false) private OffsetDateTime consentAcceptedAt;
  @Column(name = "merged_into") private String mergedInto;
  /** The customer's name when they added the property (shown to staff). */
  @Column(name = "created_by_name") private String createdByName;
  @Version private long version;

  protected Property() {}

  public Property(String id, String title, String type, String location, String source, String sourceMode, String intent,
      String bedrooms, String area, String createdBy, OffsetDateTime createdAt, OffsetDateTime consentAcceptedAt) {
    this.id = id;
    this.title = title;
    this.type = type;
    this.location = location;
    this.source = source;
    this.sourceMode = sourceMode;
    this.intent = intent;
    this.bedrooms = bedrooms;
    this.area = area;
    this.createdBy = createdBy;
    this.createdAt = createdAt;
    this.consentAcceptedAt = consentAcceptedAt;
  }

  public void setCreatedByName(String name) {
    this.createdByName = name;
  }

  /** Account deletion: the property stays (it describes the building) without a link to the customer. */
  public void unlinkCustomer(String pseudonym) {
    this.createdBy = pseudonym;
    this.createdByName = null;
  }

  /** Staff merged this duplicate into the record that is kept. */
  public void mergeInto(String keptId) {
    this.mergedInto = keptId;
  }

  public String getMergedInto() { return mergedInto; }
  @JsonIgnore public String getCreatedByName() { return createdByName; }
  public String getId() { return id; }
  public String getTitle() { return title; }
  public String getType() { return type; }
  public String getLocation() { return location; }
  public String getSource() { return source; }
  public String getSourceMode() { return sourceMode; }
  public String getIntent() { return intent; }
  public String getBedrooms() { return bedrooms; }
  public String getArea() { return area; }
  public OffsetDateTime getCreatedAt() { return createdAt; }
  public String getCreatedBy() { return createdBy; }
  public OffsetDateTime getConsentAcceptedAt() { return consentAcceptedAt; }
}
