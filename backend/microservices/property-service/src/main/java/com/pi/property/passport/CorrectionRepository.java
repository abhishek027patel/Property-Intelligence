package com.pi.property.passport;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CorrectionRepository extends JpaRepository<CorrectionRow, String> {
  List<CorrectionRow> findByPropertyId(String propertyId);

  List<CorrectionRow> findByPropertyIdAndOwnerId(String propertyId, String ownerId);

  List<CorrectionRow> findByPropertyIdAndStatus(String propertyId, String status);

  List<CorrectionRow> findByOwnerIdOrderByIdAsc(String ownerId);

  List<CorrectionRow> findByStatus(String status);

  boolean existsByPropertyIdAndEventIdAndStatus(String propertyId, String eventId, String status);
}
