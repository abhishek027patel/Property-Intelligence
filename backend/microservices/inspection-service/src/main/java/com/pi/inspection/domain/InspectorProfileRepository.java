package com.pi.inspection.domain;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InspectorProfileRepository extends JpaRepository<InspectorProfile, String> {
  List<InspectorProfile> findAllByOrderByIdAsc();
}
