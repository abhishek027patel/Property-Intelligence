package com.pi.inspection.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Service-to-service calls under /internal (privacy export and deletion, called by document-service). The gateways never
 * route /internal; this token (INTERNAL_TOKEN, the same secret in every service) is the second lock. Unset = refused.
 */
@Component
public class InternalToken {
  private final byte[] expected;

  public InternalToken(@Value("${INTERNAL_TOKEN:}") String token) {
    this.expected = token.getBytes(StandardCharsets.UTF_8);
  }

  public void check(String given) {
    if (expected.length == 0) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "INTERNAL_TOKEN is not configured");
    if (given == null || !MessageDigest.isEqual(expected, given.getBytes(StandardCharsets.UTF_8))) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Internal calls only");
    }
  }
}
