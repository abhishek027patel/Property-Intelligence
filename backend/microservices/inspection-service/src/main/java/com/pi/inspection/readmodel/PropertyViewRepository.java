package com.pi.inspection.readmodel;

import org.springframework.data.jpa.repository.JpaRepository;

public interface PropertyViewRepository extends JpaRepository<PropertyView, String> {
  java.util.List<PropertyView> findByCreatedBy(String createdBy);
}
