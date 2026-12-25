package com.pi.property.passport;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A stored Passport link. */
@Entity
@Table(name = "passport_shares")
public class ShareRow {
  @Id private String id;
  @Column(name = "property_id", nullable = false) private String propertyId;
  @Column(name = "owner_id", nullable = false) private String ownerId;
  @Column(name = "token_hash", nullable = false, unique = true) private String tokenHash;
  @Column(nullable = false) private String status;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private Share body;
  @Version private long version;

  protected ShareRow() {}

  public ShareRow(Share body) {
    set(body);
  }

  /** The record; the columns follow it. */
  public void set(Share next) {
    id = next.id();
    propertyId = next.propertyId();
    ownerId = next.ownerId();
    tokenHash = next.tokenHash();
    status = next.status();
    body = next;
  }

  public Share body() {
    return body;
  }
}
