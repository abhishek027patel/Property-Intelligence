package com.pi.inspection.domain;

import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import org.springframework.data.domain.Limit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InspectionJobRepository extends JpaRepository<InspectionJob, String> {
  List<InspectionJob> findAllByOrderByRequestedAtDesc();
  List<InspectionJob> findByIdGreaterThanOrderByIdAsc(String after, Limit limit);
  List<InspectionJob> findByStatusAndIdGreaterThanOrderByIdAsc(JobStatus status, String after, Limit limit);
  List<InspectionJob> findByStatusOrderByIdAsc(JobStatus status);

  /** Everything staff may still have to act on, however many, plus finished jobs requested since a day. */
  @Query("select j from InspectionJob j where j.status not in :finished or j.payment = :refundDue or j.requestedAt >= :since order by j.requestedAt desc")
  List<InspectionJob> current(@Param("finished") Collection<JobStatus> finished, @Param("refundDue") PaymentStatus refundDue, @Param("since") OffsetDateTime since);
  /** Everybody who booked and still has an account, oldest booking first. */
  @Query("select new com.pi.inspection.domain.InspectionJobRepository$Customer(j.customerId, j.customerName, j.customerEmail) from InspectionJob j where j.customerId is not null and j.customerId not like 'deleted:%' order by j.requestedAt")
  List<Customer> customers();

  record Customer(String id, String name, String email) {}

  List<InspectionJob> findByPropertyId(String propertyId);
  List<InspectionJob> findByCustomerIdOrderByRequestedAtAsc(String customerId);
  List<InspectionJob> findByPropertyIdAndStatusIn(String propertyId, Collection<JobStatus> statuses);

  /**
   * Bookings of the same home, or with the same limited offer, take turns until the transaction ends. Without it two at
   * the same moment would both find the place free.
   */
  @Query(value = "select 1 from pg_advisory_xact_lock(hashtextextended(:key, 0))", nativeQuery = true)
  Integer takeTurns(@Param("key") String key);

  /** Bookings that used an offer, for limits on uses (cancelled bookings do not count). */
  long countByOfferIdAndStatusNot(String offerId, JobStatus status);
}
