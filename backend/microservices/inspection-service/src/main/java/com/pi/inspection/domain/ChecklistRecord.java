package com.pi.inspection.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Stored checklist version: the body as the API returns it, plus family and status for queries. */
@Entity
@Table(name = "checklists")
public class ChecklistRecord {
  @Id private String id;
  @Column(nullable = false) private String family;
  @Enumerated(EnumType.STRING) @Column(nullable = false) private Checklist.Status status;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private Checklist body;
  @Version @Column(name = "record_version") private long recordVersion;

  protected ChecklistRecord() {}

  public ChecklistRecord(Checklist body) {
    this.id = body.id();
    set(body);
  }

  public void set(Checklist next) {
    this.family = next.family();
    this.status = next.status();
    this.body = next;
  }

  public String getId() { return id; }
  public Checklist getBody() { return body; }
  public long getRecordVersion() { return recordVersion; }
}
