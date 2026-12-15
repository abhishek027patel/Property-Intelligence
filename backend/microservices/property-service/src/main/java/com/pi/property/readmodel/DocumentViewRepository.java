package com.pi.property.readmodel;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DocumentViewRepository extends JpaRepository<DocumentView, String> {
  List<DocumentView> findByPropertyId(String propertyId);

  List<DocumentView> findByPropertyIdOrderByUpdatedAtAsc(String propertyId);
}
