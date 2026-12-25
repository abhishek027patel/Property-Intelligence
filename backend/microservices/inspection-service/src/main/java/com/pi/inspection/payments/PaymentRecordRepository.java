package com.pi.inspection.payments;

import java.util.Collection;
import java.util.List;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PaymentRecordRepository extends JpaRepository<PaymentRecord, String> {
  List<PaymentRecord> findAllByOrderByRecordedAtDesc(Limit limit);

  List<PaymentRecord> findByJobIdOrderByRecordedAtDesc(String jobId);

  List<PaymentRecord> findByJobIdInOrderByRecordedAtAsc(Collection<String> jobIds);
}
