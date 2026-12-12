package com.pi.inspection.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

/** What booking and the inspector app need about a property, copied from PropertyCreated. */
@Entity
@Table(name = "property_view")
public class PropertyView {
  @Id private String id;
  @Column(nullable = false) private String title;
  @Column(nullable = false) private String location;
  @Column(nullable = false) private String address;
  @Column(name = "created_by", nullable = false) private String createdBy;
  @Column(name = "updated_at", nullable = false) private OffsetDateTime updatedAt;

  protected PropertyView() {}

  public PropertyView(String id, String title, String location, String address, String createdBy) {
    this.id = id;
    this.title = title;
    this.location = location;
    this.address = address;
    this.createdBy = createdBy;
    this.updatedAt = OffsetDateTime.now();
  }

  public String getId() { return id; }
  public String getTitle() { return title; }
  public String getLocation() { return location; }
  public String getAddress() { return address; }
  public String getCreatedBy() { return createdBy; }
}
