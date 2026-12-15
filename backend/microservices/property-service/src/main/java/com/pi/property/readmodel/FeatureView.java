package com.pi.property.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A feature switch from the platform settings (SettingsChanged); a switch with no row is on. */
@Entity
@Table(name = "feature_view")
public class FeatureView {
  @Id private String name;
  @Column(nullable = false) private boolean enabled;

  protected FeatureView() {}

  public FeatureView(String name, boolean enabled) {
    this.name = name;
    this.enabled = enabled;
  }

  public boolean isEnabled() { return enabled; }
}
