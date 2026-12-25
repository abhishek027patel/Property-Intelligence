package com.pi.property.domain;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PropertyRepository extends JpaRepository<Property, String> {
  List<Property> findBySourceIgnoreCaseAndMergedIntoIsNullOrderByIdAsc(String source);

  List<Property> findByCreatedByAndMergedIntoIsNullOrderByCreatedAtDesc(String createdBy);

  List<Property> findAllByOrderByCreatedAtDesc();

  List<Property> findByCreatedByOrderByCreatedAtAsc(String createdBy);
}
