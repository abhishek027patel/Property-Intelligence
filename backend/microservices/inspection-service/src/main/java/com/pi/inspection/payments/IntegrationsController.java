package com.pi.inspection.payments;

import com.pi.inspection.security.InternalToken;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/** What this service has connected, without any secret (document-service shows it to admins, SSOT 140.5). */
@RestController
public class IntegrationsController {
  private final PaymentGateway gateway;
  private final InternalToken token;

  public IntegrationsController(PaymentGateway gateway, InternalToken token) {
    this.gateway = gateway;
    this.token = token;
  }

  @GetMapping("/internal/integrations")
  public List<Map<String, Object>> integrations(@RequestHeader(value = "X-Internal-Token", required = false) String given) {
    token.check(given);
    boolean configured = !"none".equals(gateway.provider());
    return List.of(Map.of("area", "Online payment", "provider", gateway.provider(), "configured", configured,
        "detail", configured ? "Payment links + signed webhook" : "Operations record payments manually"));
  }
}
