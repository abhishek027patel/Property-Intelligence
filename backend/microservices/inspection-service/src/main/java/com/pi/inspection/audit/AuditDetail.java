package com.pi.inspection.audit;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * Describes this request's write for the audit log (SSOT 57, 140.6), like auditDetail() in the monolith. The gateway
 * records every successful write and takes the detail from this header, then removes it before the response leaves.
 * Keep before/after small: they travel in a response header.
 */
public final class AuditDetail {
  public static final String HEADER = "X-Audit-Detail";
  private static final ObjectMapper JSON = new ObjectMapper();

  private AuditDetail() {}

  /** Whether this runs in a web request (else there is nothing to describe, so callers skip working out before/after). */
  public static boolean active() {
    return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes;
  }

  /** For a call without a signed-in person (the payment provider's webhook): who the record names instead. */
  public static void describeAs(String actorId, String actorName, String action, String entityType, String entityId, Object before, Object after) {
    send(detail(action, entityType, entityId, before, after, actorId, actorName));
  }

  /** Sets the header on the current response; does nothing outside a web request (unit tests, event listeners). */
  public static void describe(String action, String entityType, String entityId, Object before, Object after) {
    send(detail(action, entityType, entityId, before, after, null, null));
  }

  public static String encode(String action, String entityType, String entityId, Object before, Object after) {
    return encode(detail(action, entityType, entityId, before, after, null, null));
  }

  private static void send(Map<String, Object> detail) {
    if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes servlet) {
      HttpServletResponse response = servlet.getResponse();
      if (response != null) response.setHeader(HEADER, encode(detail));
    }
  }

  private static Map<String, Object> detail(String action, String entityType, String entityId, Object before, Object after, String actorId, String actorName) {
    Map<String, Object> detail = fields("action", action, "entityType", entityType, "entityId", entityId, "before", before, "after", after);
    if (actorId != null) detail.putAll(fields("actorId", actorId, "actorName", actorName));
    return detail;
  }

  private static String encode(Map<String, Object> detail) {
    try {
      return Base64.getUrlEncoder().withoutPadding().encodeToString(JSON.writeValueAsBytes(detail));
    } catch (JacksonException e) {
      throw new IllegalStateException("audit detail is not serialisable", e);
    }
  }

  /** A map that keeps nulls (Map.of does not allow them) and the order given. */
  public static Map<String, Object> fields(Object... keysAndValues) {
    Map<String, Object> m = new LinkedHashMap<>();
    for (int i = 0; i + 1 < keysAndValues.length; i += 2) m.put((String) keysAndValues[i], keysAndValues[i + 1]);
    return m;
  }
}
