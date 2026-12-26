package com.pi.inspection.domain;

import java.util.List;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.Query;

public interface ReportRecordRepository extends JpaRepository<ReportRecord, String> {
  /** For the list: without the versions, of which a report keeps up to 100 whole copies. */
  @Query("select new com.pi.inspection.domain.ReportRecordRepository$Listed(r.jobId, r.current) from ReportRecord r where r.jobId > :after order by r.jobId")
  List<Listed> listed(@Param("after") String after, Limit limit);

  record Listed(String jobId, ReportDraft current) {}

  List<ReportRecord> findByCorrectionWaitingTrue();
  List<ReportRecord> findByLastCorrectionAtNotNullOrderByLastCorrectionAtDesc(Limit limit);
}
