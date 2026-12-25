package com.pi.property.decision;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** The buyer's purchase figures for one property. */
@Entity
@Table(name = "purchase_figures")
public class Figures {
  @Id @Column(name = "property_id") private String propertyId;
  @Column(name = "owner_id", nullable = false) private String ownerId;
  @Column(nullable = false) private String status;
  @JdbcTypeCode(SqlTypes.JSON) @Column(columnDefinition = "jsonb") private Inputs inputs;
  @Column(name = "updated_at", nullable = false) private String updatedAt;
  @Version private long version;

  protected Figures() {}

  public Figures(String propertyId) {
    this.propertyId = propertyId;
  }

  void enter(String owner, Inputs next, String at) {
    ownerId = owner;
    inputs = next;
    updatedAt = at;
    status = "ACTIVE";
  }

  void erase(String pseudonym) {
    ownerId = pseudonym;
    inputs = null;
    status = "ERASED";
  }

  boolean known() { return status.equals("ACTIVE") && inputs != null; }
  String getPropertyId() { return propertyId; }
  String getOwnerId() { return ownerId; }
  Inputs getInputs() { return inputs; }
  String getUpdatedAt() { return updatedAt; }
}
