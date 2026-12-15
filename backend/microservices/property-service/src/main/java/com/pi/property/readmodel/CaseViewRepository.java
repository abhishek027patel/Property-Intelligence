package com.pi.property.readmodel;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CaseViewRepository extends JpaRepository<CaseView, String> {
  List<CaseView> findByPropertyId(String propertyId);
}
