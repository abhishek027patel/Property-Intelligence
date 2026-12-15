package com.pi.inspection.api;

import com.pi.inspection.domain.InspectorProfile.Unavailability;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;

/** Inspector profile body: the same limits as profileSchema in the monolith. `id` is only read when creating. */
public record InspectorRequest(
    @Pattern(regexp = "^INS-\\d{2,6}$") String id,
    @NotBlank @Size(min = 2, max = 120) String name,
    @NotNull @Size(min = 1, max = 20) List<@NotBlank @Size(min = 2, max = 60) String> cities,
    @NotNull @Size(max = 20) List<@NotBlank @Size(min = 2, max = 120) String> qualifications,
    @NotNull Boolean active,
    @Size(max = 100) String userId,
    @NotNull @Size(max = 100) List<@Valid Leave> unavailable,
    @NotNull @Min(1) @Max(6) Integer dailyCapacity) {

  public record Leave(@NotNull LocalDate from, @NotNull LocalDate to, @Size(max = 200) String reason) {
    @AssertTrue(message = "from must not be after to")
    public boolean isOrdered() {
      return from == null || to == null || !from.isAfter(to);
    }

    Unavailability toDomain() {
      return new Unavailability(from, to, reason == null ? "" : reason.trim());
    }
  }

  List<String> trimmedCities() { return cities.stream().map(String::trim).toList(); }
  List<String> trimmedQualifications() { return qualifications.stream().map(String::trim).toList(); }
  List<Unavailability> leave() { return unavailable.stream().map(Leave::toDomain).toList(); }
}
