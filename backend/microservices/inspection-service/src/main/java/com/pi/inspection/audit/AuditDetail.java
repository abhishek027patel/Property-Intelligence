package com.pi.inspection.audit;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * Describes this request's write for the audit log (SSOT 57, 140.6), like auditDetail() in the monolith. The gateway
 * records every successful write and takes the detail from this header, then removes it before the response leaves.
 * Keep before/after small: they travel in a response header.
 */
public final class AuditDetail {
  public static final String HEADER = "X-Audit-Detail";
  private static final ObjectMapper JSON = new ObjectMapper().findAndRegisterModules().disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

  private AuditDetail() {}

  /** Whether this runs in a web request (else there is nothing to describe, so callers skip working out before/after). */
  public static boolean active() {
    return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes;
  }

  /** Sets the header on the current response; does nothing outside a web request (unit tests, event listeners). */
  public static void describe(String action, String entityType, String entityId, Object before, Object after) {
    RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
    if (attributes instanceof ServletRequestAttributes servlet) {
      HttpServletResponse response = servlet.getResponse();
      if (response != null) response.setHeader(HEADER, encode(action, entityType, entityId, before, after));
    }
  }

  public static String encode(String action, String entityType, String entityId, Object before, Object after) {
    Map<String, Object> detail = new LinkedHashMap<>();
    detail.put("action", action);
    detail.put("entityType", entityType);
    detail.put("entityId", entityId);
    detail.put("before", before);
    detail.put("after", after);
    try {
      return Base64.getUrlEncoder().withoutPadding().encodeToString(JSON.writeValueAsBytes(detail));
    } catch (JsonProcessingException e) {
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
