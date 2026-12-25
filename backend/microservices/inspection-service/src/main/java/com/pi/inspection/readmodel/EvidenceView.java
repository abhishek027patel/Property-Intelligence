package com.pi.inspection.readmodel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** A stored photo or video, copied from EvidenceStored (evidence-service owns the file and its integrity check). */
@Entity
@Table(name = "evidence_view")
public class EvidenceView {
  @Id private String id;
  @Column(name = "job_id", nullable = false) private String jobId;
  @Column(name = "checklist_item_id", nullable = false) private String checklistItemId;
  @Column(name = "file_name", nullable = false) private String fileName;
  @Column(name = "stored_at", nullable = false) private String storedAt;
  @Column(name = "created_by", nullable = false) private String createdBy;

  @Column(name = "content_type") private String contentType;

  protected EvidenceView() {}

  public EvidenceView(String id, String jobId, String checklistItemId, String fileName, String storedAt, String createdBy, String contentType) {
    this.id = id;
    this.jobId = jobId;
    this.checklistItemId = checklistItemId;
    this.fileName = fileName;
    this.storedAt = storedAt;
    this.createdBy = createdBy;
    this.contentType = contentType;
  }

  public String getId() { return id; }
  public String getJobId() { return jobId; }
  public String getChecklistItemId() { return checklistItemId; }
  public String getFileName() { return fileName; }
  public String getStoredAt() { return storedAt; }
  public String getContentType() { return contentType; }
  public String getCreatedBy() { return createdBy; }
}
