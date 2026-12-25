package com.pi.inspection.domain;

import java.util.List;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReportRecordRepository extends JpaRepository<ReportRecord, String> {
  List<ReportRecord> findByJobIdGreaterThanOrderByJobIdAsc(String after, Limit limit);
  List<ReportRecord> findByCorrectionWaitingTrue();
  List<ReportRecord> findByLastCorrectionAtNotNullOrderByLastCorrectionAtDesc(Limit limit);
}
