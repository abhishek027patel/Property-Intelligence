package com.pi.inspection.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

/** A customer's latest decision on the terms and privacy notice (purpose "service"). */
@Entity
@Table(name = "consent_view")
public class ConsentView {
  @Id @Column(name = "customer_id") private String customerId;
  @Column(nullable = false) private boolean granted;
  @Column(name = "terms_version", nullable = false) private String termsVersion;
  @Column(name = "privacy_notice_version", nullable = false) private String privacyNoticeVersion;
  @Column(name = "updated_at", nullable = false) private OffsetDateTime updatedAt;

  protected ConsentView() {}

  public ConsentView(String customerId, boolean granted, String termsVersion, String privacyNoticeVersion, OffsetDateTime updatedAt) {
    this.customerId = customerId;
    this.granted = granted;
    this.termsVersion = termsVersion;
    this.privacyNoticeVersion = privacyNoticeVersion;
    this.updatedAt = updatedAt;
  }

  /** Same rule as needsAcceptance in packages/domain/src/privacy.ts. */
  public static boolean needsAcceptance(ConsentView consent, PolicyView policies) {
    return consent == null || !consent.granted || !consent.termsVersion.equals(policies.getTermsVersion())
        || !consent.privacyNoticeVersion.equals(policies.getPrivacyNoticeVersion());
  }

  public String getCustomerId() { return customerId; }
  public OffsetDateTime getUpdatedAt() { return updatedAt; }
}
