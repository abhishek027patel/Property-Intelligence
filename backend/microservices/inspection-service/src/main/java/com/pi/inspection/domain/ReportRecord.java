package com.pi.inspection.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.List;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A job's report: the current draft and every saved version (each save is kept, up to 100). */
@Entity
@Table(name = "reports")
public class ReportRecord {
  public static final int MAX_VERSIONS = 100;

  @Id @Column(name = "job_id") private String jobId;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private ReportDraft current;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<Version> versions = new ArrayList<>();
  @jakarta.persistence.Version @Column(name = "record_version") private long recordVersion;

  public record Version(int version, String savedAt, String savedBy, ReportDraft snapshot) {}

  protected ReportRecord() {}

  public ReportRecord(ReportDraft first) {
    this.jobId = first.jobId();
    save(first);
  }

  /** Makes this the current draft and keeps it as a version. */
  public void save(ReportDraft next) {
    this.current = next;
    List<Version> all = new ArrayList<>(versions);
    all.add(new Version(next.version(), next.updatedAt(), next.updatedBy(), next));
    this.versions = all.size() > MAX_VERSIONS ? new ArrayList<>(all.subList(all.size() - MAX_VERSIONS, all.size())) : all;
  }

  public String getJobId() { return jobId; }
  public ReportDraft getCurrent() { return current; }
  public List<Version> getVersions() { return versions; }
  public long getRecordVersion() { return recordVersion; }
}
