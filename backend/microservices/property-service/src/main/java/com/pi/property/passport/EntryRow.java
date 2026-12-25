package com.pi.property.passport;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A stored Passport entry. */
@Entity
@Table(name = "passport_entries")
public class EntryRow {
  @Id private String id;
  @Column(name = "property_id", nullable = false) private String propertyId;
  @Column(name = "owner_id", nullable = false) private String ownerId;
  @Column(nullable = false) private String status;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private Entry body;
  @Version private long version;

  protected EntryRow() {}

  public EntryRow(Entry body) {
    set(body);
  }

  /** The record; the columns follow it. */
  public void set(Entry next) {
    id = next.id();
    propertyId = next.propertyId();
    ownerId = next.ownerId();
    status = next.status();
    body = next;
  }

  public Entry body() {
    return body;
  }
}
