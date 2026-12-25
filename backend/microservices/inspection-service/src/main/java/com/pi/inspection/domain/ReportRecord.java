package com.pi.inspection.domain;

import com.pi.inspection.domain.ReportCorrection.Corrected;
import com.pi.inspection.domain.ReportCorrection.Revision;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** A job's report: the current draft or approved report, every saved version (up to 100), and corrections after approval. */
@Entity
@Table(name = "reports")
public class ReportRecord {
  public static final int MAX_VERSIONS = 100;

  @Id @Column(name = "job_id") private String jobId;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private ReportDraft current;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<Version> versions = new ArrayList<>();
  /** Mistakes reported after approval, oldest first, and what the lists look for. */
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<ReportCorrection> corrections = new ArrayList<>();
  @Column(name = "correction_waiting", nullable = false) private boolean correctionWaiting;
  @Column(name = "last_correction_at") private String lastCorrectionAt;
  /** The copy QA corrects while {@code current} stays the approved report; null when nothing is being corrected. */
  @JdbcTypeCode(SqlTypes.JSON) @Column(columnDefinition = "jsonb") private Revision revision;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<Corrected> corrected = new ArrayList<>();
  @jakarta.persistence.Version @Column(name = "record_version") private long recordVersion;

  public record Version(int version, String savedAt, String savedBy, ReportDraft snapshot) {}

  protected ReportRecord() {}

  public ReportRecord(ReportDraft first) {
    this.jobId = first.jobId();
    save(first);
  }

  /** Keeps this as a version and makes it the current draft, or the corrected copy while one is being made. */
  public void save(ReportDraft next) {
    if (revision == null) this.current = next;
    else this.revision = new Revision(next, revision.openedAt(), revision.openedBy());
    List<Version> all = new ArrayList<>(versions);
    all.add(new Version(next.version(), next.updatedAt(), next.updatedBy(), next));
    this.versions = keep(all);
  }

  /** The latest 100 versions, and always every version that was approved. */
  private List<Version> keep(List<Version> all) {
    Set<Integer> always = new HashSet<>();
    if (revision != null) always.add(current.version());
    corrected.forEach(c -> always.addAll(List.of(c.version(), c.replaced())));
    List<Version> kept = new ArrayList<>();
    for (int i = 0; i < all.size(); i++) if (i >= all.size() - MAX_VERSIONS || always.contains(all.get(i).version())) kept.add(all.get(i));
    return kept;
  }

  /** What the editor shows: the corrected copy while there is one. */
  public ReportDraft draft() {
    return revision == null ? current : revision.draft();
  }

  public int nextVersion() {
    return Math.max(draft().version(), versions.stream().mapToInt(Version::version).max().orElse(0)) + 1;
  }

  public void setCorrections(List<ReportCorrection> next) {
    this.corrections = new ArrayList<>(next);
    this.correctionWaiting = next.stream().anyMatch(ReportCorrection::waiting);
    this.lastCorrectionAt = next.isEmpty() ? null : next.getLast().at();
  }

  /** One copy to correct, however many requests are accepted; it goes when none is left. */
  public void correcting(String at, String by) {
    boolean accepted = corrections.stream().anyMatch(c -> c.status().equals("ACCEPTED"));
    if (!accepted) this.revision = null;
    else if (revision == null) this.revision = new Revision(current, at, by);
  }

  /** The corrected copy becomes the report. */
  public Corrected publishCorrected(String at, String note, String by) {
    Corrected done = new Corrected(at, revision.draft().version(), note, by, current.version());
    this.corrected = new ArrayList<>(corrected);
    this.corrected.add(done);
    this.current = revision.draft();
    this.revision = null;
    setCorrections(corrections.stream().map(c -> c.status().equals("ACCEPTED") ? c.published(at) : c).toList());
    return done;
  }

  public String getJobId() { return jobId; }
  public ReportDraft getCurrent() { return current; }
  public List<Version> getVersions() { return versions; }
  public List<ReportCorrection> getCorrections() { return corrections; }
  public boolean isCorrectionWaiting() { return correctionWaiting; }
  public Revision getRevision() { return revision; }
  public List<Corrected> getCorrected() { return corrected; }
  public long getRecordVersion() { return recordVersion; }
}
