package com.pi.inspection.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "drafts")
public class DraftRecord {
  @Id @Column(name = "job_id") private String jobId;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private InspectionDraft body;
  @Version private long version;

  protected DraftRecord() {}

  public DraftRecord(InspectionDraft body) {
    this.jobId = body.jobId();
    this.body = body;
  }

  public void set(InspectionDraft next) {
    this.body = next;
  }

  public String getJobId() { return jobId; }
  public InspectionDraft getBody() { return body; }
}
