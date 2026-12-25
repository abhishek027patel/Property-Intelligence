package com.pi.property.readmodel;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PartnerViewRepository extends JpaRepository<PartnerView, String> {
  List<PartnerView> findByPropertyId(String propertyId);
}
