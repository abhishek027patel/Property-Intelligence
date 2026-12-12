package com.pi.property.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** The customer workspace for one property (the delivered report and its records), stored as the API returns it. */
@Entity
@Table(name = "workspaces")
public class Workspace {
  @Id @Column(name = "property_id") private String propertyId;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private String body;
  @Column(name = "is_sample", nullable = false) private boolean sample;
  @Column(name = "updated_at", nullable = false) private OffsetDateTime updatedAt;

  protected Workspace() {}

  public Workspace(String propertyId, String body, boolean sample, OffsetDateTime updatedAt) {
    this.propertyId = propertyId;
    this.body = body;
    this.sample = sample;
    this.updatedAt = updatedAt;
  }

  public String getPropertyId() { return propertyId; }
  public String getBody() { return body; }
  public boolean isSample() { return sample; }
}
