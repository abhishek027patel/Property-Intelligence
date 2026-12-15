package com.pi.property.domain;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PropertyRepository extends JpaRepository<Property, String> {
  Optional<Property> findFirstBySourceIgnoreCaseAndMergedIntoIsNull(String source);

  List<Property> findByCreatedByAndMergedIntoIsNullOrderByCreatedAtDesc(String createdBy);

  List<Property> findAllByOrderByCreatedAtDesc();

  List<Property> findByCreatedByOrderByCreatedAtAsc(String createdBy);
}
