package com.pi.property.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;

/** Matches IntakeSubmission in backend/contracts/openapi/property-intelligence.v1.yaml. */
public record IntakeRequest(
    @NotNull @Pattern(regexp = "url|address|id") String sourceMode,
    @NotBlank @Size(min = 3, max = 500) String source,
    @NotNull @Pattern(regexp = "Apartment|Independent home|Villa|Plot / land|Plot") String propertyType,
    @NotNull @Pattern(regexp = "Considering purchase|Already own it|Preparing to sell|Advising a client") String intent,
    @Size(max = 80) String city,
    @Size(max = 10) String bedrooms,
    @Size(max = 40) String area,
    @NotNull @Valid Consent consent) {

  public record Consent(@AssertTrue boolean authorisedToShare, @NotNull OffsetDateTime acceptedAt) {}
}
