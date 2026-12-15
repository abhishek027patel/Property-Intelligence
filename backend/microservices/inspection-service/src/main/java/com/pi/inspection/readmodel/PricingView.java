package com.pi.inspection.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** The pricing part of the platform settings (one row), as SettingsChanged last sent it. */
@Entity
@Table(name = "pricing_view")
public class PricingView {
  public static final String ID = "platform";

  @Id private String id;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private String body;

  protected PricingView() {}

  public PricingView(String body) {
    this.id = ID;
    this.body = body;
  }

  public String getBody() { return body; }
}
