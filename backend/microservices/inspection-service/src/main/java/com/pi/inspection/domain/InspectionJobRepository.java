package com.pi.inspection.domain;

import com.pi.inspection.domain.JobState.JobStatus;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InspectionJobRepository extends JpaRepository<InspectionJob, String> {
  List<InspectionJob> findAllByOrderByRequestedAtDesc();
  List<InspectionJob> findByStatusOrderByRequestedAtDesc(JobStatus status);
  List<InspectionJob> findByPropertyId(String propertyId);
  List<InspectionJob> findByCustomerIdOrderByRequestedAtAsc(String customerId);
  List<InspectionJob> findByPropertyIdAndStatusIn(String propertyId, java.util.Collection<JobStatus> statuses);
}
