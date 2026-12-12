package com.pi.inspection.readmodel;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EvidenceViewRepository extends JpaRepository<EvidenceView, String> {
  List<EvidenceView> findByJobIdOrderByStoredAtAscIdAsc(String jobId);
}
