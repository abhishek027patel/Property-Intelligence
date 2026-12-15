package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.audit.AuditDetail;
import java.time.OffsetDateTime;
import java.util.Base64;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/** The X-Audit-Detail header the gateway reads: base64url JSON, nulls kept, times as ISO text. */
class AuditDetailTest {
  @AfterEach
  void clear() {
    RequestContextHolder.resetRequestAttributes();
  }

  @Test
  void describesTheCurrentResponse() throws Exception {
    MockHttpServletResponse response = new MockHttpServletResponse();
    RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest(), response));
    AuditDetail.describe("Job action SCHEDULE", "job", "JOB-1", AuditDetail.fields("scheduledAt", null),
        AuditDetail.fields("scheduledAt", OffsetDateTime.parse("2026-12-20T10:00:00+05:30")));
    JsonNode d = new ObjectMapper().readTree(Base64.getUrlDecoder().decode(response.getHeader(AuditDetail.HEADER)));
    assertThat(d.get("action").asText()).isEqualTo("Job action SCHEDULE");
    assertThat(d.get("entityId").asText()).isEqualTo("JOB-1");
    assertThat(d.get("before").get("scheduledAt").isNull()).isTrue();
    assertThat(d.get("after").get("scheduledAt").asText()).startsWith("2026-12-20T");
  }

  @Test
  void doesNothingOutsideARequest() {
    AuditDetail.describe("x", "y", "z", null, null); // no exception
    assertThat(AuditDetail.encode("x", "y", "z", null, null)).doesNotContain("=").doesNotContain("+").doesNotContain("/");
  }
}
