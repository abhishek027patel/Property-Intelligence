package com.pi.inspection.domain;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.pi.inspection.domain.JobState.AuditEntry;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.domain.JobState.QaFindingReview;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Inspection job aggregate. QA reviews and the audit trail are stored as JSONB with the job. */
@Entity
@Table(name = "jobs")
public class InspectionJob {
  @Id private String id;
  @Column(name = "property_id", nullable = false) private String propertyId;
  @Column(name = "property_title", nullable = false) private String propertyTitle;
  @Column(nullable = false) private String city;
  @Column(name = "customer_name", nullable = false) private String customerName;
  @Column(nullable = false) private String product;
  @Column(name = "price_inr", nullable = false) private int priceInr;
  /** Price before discount, the discount and the offer used (dynamic pricing; null list price on older jobs). */
  @Column(name = "list_price_inr") private Integer listPriceInr;
  @Column(name = "discount_inr", nullable = false) private int discountInr;
  @Column(name = "offer_id") private String offerId;
  @Column(name = "offer_label") private String offerLabel;
  @Column(name = "offer_code") private String offerCode;
  @Enumerated(EnumType.STRING) @Column(nullable = false) private PaymentStatus payment;
  @Enumerated(EnumType.STRING) @Column(nullable = false) private JobStatus status;
  @Column(name = "requested_at", nullable = false) private OffsetDateTime requestedAt;
  @Column(name = "scheduled_at") private OffsetDateTime scheduledAt;
  @Column(name = "inspector_id") private String inspectorId;
  @Column(name = "customer_notes", nullable = false) private String customerNotes = "";
  @Column(name = "internal_notes", nullable = false) private String internalNotes = "";
  @Column(name = "customer_id") private String customerId;
  @Column(name = "customer_email") private String customerEmail;
  @Column(name = "customer_phone") private String customerPhone;
  @Column(name = "whatsapp_opt_in", nullable = false) private boolean whatsappOptIn;
  @Column(name = "access_contact", nullable = false) private String accessContact = "";
  /** Set at scheduling: where the inspector goes, and the checklist version pinned for this job. */
  private String address;
  @Column(name = "checklist_id") private String checklistId;
  @Column(name = "payment_link_id") private String paymentLinkId;
  @Column(name = "payment_link_url") private String paymentLinkUrl;
  @Column(name = "payment_link_expires_at") private OffsetDateTime paymentLinkExpiresAt;
  /** The inspection is back with the inspector: when and why (null otherwise). */
  @JdbcTypeCode(SqlTypes.JSON) @Column(columnDefinition = "jsonb") private JobState.Returned returned;
  /** Money that does not fit the booking (paid twice, or too little): staff must return it or settle it. */
  @JdbcTypeCode(SqlTypes.JSON) @Column(name = "payment_review", columnDefinition = "jsonb") private PaymentRules.Review paymentReview;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<QaFindingReview> qa = new ArrayList<>();
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<AuditEntry> audit = new ArrayList<>();
  @Version private long version;

  protected InspectionJob() {}

  /** A new booking: REQUESTED and unpaid (operations record payment, or the customer pays online). */
  public static InspectionJob requested(String id, String propertyId, String propertyTitle, String city, String customerId, String customerName,
      String customerEmail, String customerPhone, boolean whatsappOptIn, String accessContact, String product, int priceInr,
      String customerNotes, OffsetDateTime at) {
    InspectionJob job = new InspectionJob();
    job.id = id;
    job.propertyId = propertyId;
    job.propertyTitle = propertyTitle;
    job.city = city;
    job.customerId = customerId;
    job.customerName = customerName;
    job.customerEmail = customerEmail;
    job.customerPhone = customerPhone;
    job.whatsappOptIn = whatsappOptIn;
    job.accessContact = accessContact;
    job.product = product;
    job.priceInr = priceInr;
    job.payment = PaymentStatus.PENDING;
    job.status = JobStatus.REQUESTED;
    job.requestedAt = at;
    job.customerNotes = customerNotes;
    job.audit = new ArrayList<>(List.of(new AuditEntry(at, "Customer", product + " requested")));
    return job;
  }

  /** At scheduling the job enters the inspector's app with the address and the current checklist version (kept after that). */
  public void pinForInspection(String address, String checklistId) {
    if (this.address == null) this.address = address;
    if (this.checklistId == null) this.checklistId = checklistId;
  }

  /** Staff merged this job's property into another record of the same customer. */
  public void moveToProperty(String propertyId, String propertyTitle) {
    this.propertyId = propertyId;
    this.propertyTitle = propertyTitle;
  }

  public void setPaymentLink(String id, String url, OffsetDateTime expiresAt) {
    this.paymentLinkId = id;
    this.paymentLinkUrl = url;
    this.paymentLinkExpiresAt = expiresAt;
  }

  /** The current online payment link, or null (paymentLink in the monolith's OpsJob). */
  public Map<String, Object> getPaymentLink() {
    if (paymentLinkId == null) return null;
    Map<String, Object> link = new java.util.LinkedHashMap<>();
    link.put("id", paymentLinkId);
    link.put("url", paymentLinkUrl);
    link.put("expiresAt", paymentLinkExpiresAt);
    return link;
  }

  /** anonymiseJob (packages/domain/src/privacy.ts): contact details go, the booking stays without a link to the account. */
  public void anonymise(String pseudonym) {
    this.customerName = "Deleted customer";
    this.customerId = pseudonym;
    this.customerEmail = null;
    this.customerPhone = null;
    this.accessContact = "";
    this.customerNotes = "";
    this.whatsappOptIn = false;
    this.paymentLinkId = null;
    this.paymentLinkUrl = null;
    this.paymentLinkExpiresAt = null;
  }

  public void setQa(List<QaFindingReview> qa) {
    this.qa = new ArrayList<>(qa);
  }

  /** Staff-only notes; never shown to customers. */
  public void setInternalNotes(String internalNotes) {
    this.internalNotes = internalNotes;
  }

  public JobState state() {
    return new JobState(id, propertyId, status, payment, scheduledAt, inspectorId, List.copyOf(qa), List.copyOf(audit), returned);
  }

  public void apply(JobState next) {
    this.status = next.status();
    this.payment = next.payment();
    this.scheduledAt = next.scheduledAt();
    this.inspectorId = next.inspectorId();
    this.qa = new ArrayList<>(next.qa());
    this.audit = new ArrayList<>(next.audit());
    this.returned = next.returned();
  }

  public void setPaymentReview(PaymentRules.Review review) {
    this.paymentReview = review;
  }

  /** An entry in the job's own trail for something that is not a workflow action. */
  public void note(OffsetDateTime at, String actor, String action) {
    this.audit = new ArrayList<>(audit);
    this.audit.add(new AuditEntry(at, actor, action));
  }

  public JobState.Returned getReturned() { return returned; }
  public PaymentRules.Review getPaymentReview() { return paymentReview; }

  /** The offer the booking used, or null. */
  public Map<String, Object> getOffer() {
    if (offerId == null) return null;
    Map<String, Object> offer = new java.util.LinkedHashMap<>();
    offer.put("id", offerId);
    offer.put("label", offerLabel);
    offer.put("code", offerCode);
    return offer;
  }


  public String getId() { return id; }
  public String getPropertyId() { return propertyId; }
  public String getPropertyTitle() { return propertyTitle; }
  public String getCity() { return city; }
  public String getCustomerName() { return customerName; }
  public String getCustomerId() { return customerId; }
  public String getCustomerEmail() { return customerEmail; }
  public String getCustomerPhone() { return customerPhone; }
  public boolean isWhatsappOptIn() { return whatsappOptIn; }
  public String getAccessContact() { return accessContact; }
  @JsonIgnore public String getAddress() { return address; }
  @JsonIgnore public String getChecklistId() { return checklistId; }
  public String getProduct() { return product; }
  public int getPriceInr() { return priceInr; }
  public int getListPriceInr() { return listPriceInr == null ? priceInr : listPriceInr; }
  public int getDiscountInr() { return discountInr; }
  @JsonIgnore public String getOfferId() { return offerId; }
  @JsonIgnore public String getOfferLabel() { return offerLabel; }
  @JsonIgnore public String getOfferCode() { return offerCode; }

  /** Keeps what the booking was quoted, so later price changes never alter it. */
  public void applyQuote(int listPriceInr, int discountInr, Pricing.AppliedOffer offer) {
    this.listPriceInr = listPriceInr;
    this.discountInr = discountInr;
    this.offerId = offer == null ? null : offer.id();
    this.offerLabel = offer == null ? null : offer.label();
    this.offerCode = offer == null ? null : offer.code();
  }
  public PaymentStatus getPayment() { return payment; }
  public JobStatus getStatus() { return status; }
  public OffsetDateTime getRequestedAt() { return requestedAt; }
  public OffsetDateTime getScheduledAt() { return scheduledAt; }
  public String getInspectorId() { return inspectorId; }
  public String getCustomerNotes() { return customerNotes; }
  public String getInternalNotes() { return internalNotes; }
  public List<QaFindingReview> getQa() { return qa; }
  public List<AuditEntry> getAudit() { return audit; }
}
