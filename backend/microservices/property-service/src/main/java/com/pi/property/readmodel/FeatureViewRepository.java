package com.pi.property.readmodel;

import org.springframework.data.jpa.repository.JpaRepository;

public interface FeatureViewRepository extends JpaRepository<FeatureView, String> {
  /** Off only when an admin switched it off. */
  default boolean isOn(String name) {
    return findById(name).map(FeatureView::isEnabled).orElse(true);
  }
}
