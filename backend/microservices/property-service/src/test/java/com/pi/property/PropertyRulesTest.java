package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;

import com.pi.property.api.IntakeRequest;
import com.pi.property.domain.PropertyIds;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import java.time.OffsetDateTime;
import java.time.Year;
import org.junit.jupiter.api.Test;

class PropertyRulesTest {
  private final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

  @Test
  void propertyIdsFollowThePlatformFormat() {
    assertThat(PropertyIds.next("Indore", Year.of(2026))).matches(PropertyIds.PATTERN).startsWith("PI-IND-2026-");
    assertThat(PropertyIds.next("Pune", Year.of(2026))).startsWith("PI-PUN-");
    assertThat(PropertyIds.next(null, Year.of(2026))).startsWith("PI-IND-");
  }

  @Test
  void intakeNeedsConsentAndAKnownIntent() {
    var ok = new IntakeRequest("address", "Flat 12, Test Residency", "Apartment", "Considering purchase", "Indore", "2", null,
        new IntakeRequest.Consent(true, OffsetDateTime.now()));
    assertThat(validator.validate(ok)).isEmpty();

    var noConsent = new IntakeRequest("address", "Flat 12, Test Residency", "Apartment", "Considering purchase", null, null, null,
        new IntakeRequest.Consent(false, OffsetDateTime.now()));
    assertThat(validator.validate(noConsent)).isNotEmpty();

    var badIntent = new IntakeRequest("url", "https://x.test", "Apartment", "Flip it", null, null, null,
        new IntakeRequest.Consent(true, OffsetDateTime.now()));
    assertThat(validator.validate(badIntent)).isNotEmpty();
  }
}
