package com.pi.property.passport;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EntryRepository extends JpaRepository<EntryRow, String> {
  List<EntryRow> findByPropertyId(String propertyId);

  List<EntryRow> findByPropertyIdAndStatus(String propertyId, String status);

  List<EntryRow> findByOwnerIdOrderByIdAsc(String ownerId);

  List<EntryRow> findByStatus(String status);
}
