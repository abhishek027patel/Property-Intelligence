package com.pi.property.passport;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ShareRepository extends JpaRepository<ShareRow, String> {
  List<ShareRow> findByPropertyId(String propertyId);

  List<ShareRow> findByPropertyIdAndOwnerIdAndStatus(String propertyId, String ownerId, String status);

  List<ShareRow> findByOwnerIdOrderByIdAsc(String ownerId);

  Optional<ShareRow> findByTokenHash(String tokenHash);
}
