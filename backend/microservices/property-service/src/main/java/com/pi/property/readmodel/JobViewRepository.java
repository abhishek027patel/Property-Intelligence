package com.pi.property.readmodel;

import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface JobViewRepository extends JpaRepository<JobView, String> {
  List<JobView> findByPropertyIdOrderByRequestedAtDesc(String propertyId);

  long countByPropertyId(String propertyId);

  List<JobView> findByPropertyIdInOrderByRequestedAtDesc(Collection<String> propertyIds);
}
