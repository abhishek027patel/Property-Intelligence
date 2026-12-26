package com.pi.property.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A quote request, a vendor project or a design of a property (copied from document- and design-service; the rest stays there). */
@Entity
@Table(name = "partner_view")
public class PartnerView {
  public static final String REQUEST = "quoteRequests";
  public static final String PROJECT = "projects";
  public static final String DESIGN = "designs";

  @Id private String id;
  @Column(nullable = false) private String kind;
  @Column(name = "property_id", nullable = false) private String propertyId;

  protected PartnerView() {}

  public PartnerView(String id, String kind, String propertyId) {
    this.id = id;
    this.kind = kind;
    this.propertyId = propertyId;
  }

  public void moveTo(String keptId) { this.propertyId = keptId; }
  public String getKind() { return kind; }
  public String getPropertyId() { return propertyId; }
}
