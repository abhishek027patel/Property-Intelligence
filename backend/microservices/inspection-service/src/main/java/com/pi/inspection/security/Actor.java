package com.pi.inspection.security;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Arrays;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * The caller, as the gateway passes it (X-Actor-*). With AUTH_MODE=oidc the gateway sets these from a verified Keycloak
 * token and drops anything the client sent, so services must only be reachable through the gateway.
 */
public record Actor(String id, String name, String email, List<String> roles) {
  public static Actor from(HttpServletRequest request) {
    String id = header(request, "X-Actor-Id");
    List<String> roles = Arrays.stream(header(request, "X-Actor-Role").split(",")).map(String::trim).filter(Access::isKnownRole).toList();
    if (id.isEmpty() || roles.isEmpty()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in required");
    String email = header(request, "X-Actor-Email");
    return new Actor(id, header(request, "X-Actor-Name"), email.isEmpty() ? null : email, roles);
  }

  public boolean can(String permission) {
    return Access.can(roles, permission);
  }

  public boolean is(String role) {
    return roles.contains(role);
  }

  /** 403 unless the caller has the permission. */
  public Actor require(String permission) {
    if (!can(permission)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Needs " + permission + ".");
    return this;
  }

  /** 403 unless the caller has one of the permissions. */
  public Actor requireAny(String... permissions) {
    if (Arrays.stream(permissions).noneMatch(this::can)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Needs " + String.join(" or ", permissions) + ".");
    return this;
  }

  /** 403 unless the caller has the role. */
  public Actor requireRole(String role) {
    if (!is(role)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not allowed for this role");
    return this;
  }

  private static String header(HttpServletRequest request, String name) {
    String value = request.getHeader(name);
    return value == null ? "" : value.trim();
  }
}
