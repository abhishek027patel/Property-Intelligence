package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import com.pi.inspection.api.AnalyticsPartController;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.Test;

/** Times go to document-service in the one UTC form the analytics rules compare as text. */
class AnalyticsPartTest {
  @Test
  void utcWithMilliseconds() {
    assertThat(AnalyticsPartController.ISO_UTC.format(OffsetDateTime.parse("2026-12-01T10:00:00+05:30"))).isEqualTo("2026-12-01T04:30:00.000Z");
    assertThat(AnalyticsPartController.ISO_UTC.format(OffsetDateTime.parse("2026-12-01T04:30:00.123456Z"))).isEqualTo("2026-12-01T04:30:00.123Z");
  }
}
