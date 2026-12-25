package com.pi.property.passport;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A stored correction request. */
@Entity
@Table(name = "passport_corrections")
public class CorrectionRow {
  @Id private String id;
  @Column(name = "property_id", nullable = false) private String propertyId;
  @Column(name = "owner_id", nullable = false) private String ownerId;
  @Column(name = "event_id", nullable = false) private String eventId;
  @Column(nullable = false) private String status;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private Correction body;
  @Version private long version;

  protected CorrectionRow() {}

  public CorrectionRow(Correction body) {
    set(body);
  }

  /** The record; the columns follow it. */
  public void set(Correction next) {
    id = next.id();
    propertyId = next.propertyId();
    ownerId = next.ownerId();
    eventId = next.eventId();
    status = next.status();
    body = next;
  }

  public Correction body() {
    return body;
  }
}
