package com.pi.inspection.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** The current terms and privacy notice versions (one row). */
@Entity
@Table(name = "policy_view")
public class PolicyView {
  public static final int ID = 1;
  @Id private int id = ID;
  @Column(name = "terms_version", nullable = false) private String termsVersion;
  @Column(name = "privacy_notice_version", nullable = false) private String privacyNoticeVersion;

  protected PolicyView() {}

  public PolicyView(String termsVersion, String privacyNoticeVersion) {
    this.termsVersion = termsVersion;
    this.privacyNoticeVersion = privacyNoticeVersion;
  }

  public String getTermsVersion() { return termsVersion; }
  public String getPrivacyNoticeVersion() { return privacyNoticeVersion; }
}
