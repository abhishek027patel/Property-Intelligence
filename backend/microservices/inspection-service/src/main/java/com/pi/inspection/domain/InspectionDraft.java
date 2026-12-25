package com.pi.inspection.domain;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

/**
 * The inspector's draft as the app sends it (draftSchema in the monolith; ISO timestamps kept as sent). Photos are referenced
 * by uploaded evidence id.
 */
public record InspectionDraft(
    @NotNull String jobId,
    String checkedInAt,
    @NotNull Map<@Size(max = 40) String, @Valid @NotNull ItemResult> results,
    @NotNull @Size(max = 40) List<@Valid @NotNull Room> rooms,
    String submittedAt,
    @NotNull String updatedAt) {

  public record ItemResult(
      @Pattern(regexp = "NOT_ASSESSED|NOT_ACCESSIBLE|LIMITED|ASSESSED") String coverage,
      @NotNull @Size(max = 2000) String coverageReason,
      @Pattern(regexp = "CRITICAL|HIGH|MEDIUM|LOW") String severity,
      @NotNull @Size(max = 4000) String observation,
      @NotNull @Size(max = 20) List<@Size(max = 100) String> photoEvidenceIds,
      @NotNull @Size(max = 40) String measurement,
      @NotNull @Size(max = 1000) String noEvidenceReason) {
    /** The same photo named twice is one photo. */
    public ItemResult {
      if (photoEvidenceIds != null) photoEvidenceIds = photoEvidenceIds.stream().distinct().toList();
    }
  }

  public record Room(@NotNull @Size(max = 60) String id, @NotNull @Size(max = 80) String room, @NotNull @Size(max = 10) String lengthM,
      @NotNull @Size(max = 10) String widthM, @NotNull @Size(max = 10) String heightM) {}

  public InspectionDraft submitted(String at) {
    return new InspectionDraft(jobId, checkedInAt, results, rooms, at, updatedAt);
  }

  public InspectionDraft notSubmitted() {
    return new InspectionDraft(jobId, checkedInAt, results, rooms, null, updatedAt);
  }
}
