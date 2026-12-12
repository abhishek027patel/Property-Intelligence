package com.pi.inspection.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A product's current price and availability. */
@Entity
@Table(name = "product_view")
public class ProductView {
  @Id private String name;
  @Column(name = "price_inr", nullable = false) private int priceInr;
  @Column(nullable = false) private boolean available;

  protected ProductView() {}

  public ProductView(String name, int priceInr, boolean available) {
    this.name = name;
    this.priceInr = priceInr;
    this.available = available;
  }

  public String getName() { return name; }
  public int getPriceInr() { return priceInr; }
  public boolean isAvailable() { return available; }
}
