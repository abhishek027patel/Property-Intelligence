package com.pi.inspection.payments;

import java.time.OffsetDateTime;

/** Online payment (PAYMENT_PROVIDER). Manual recording by operations always remains available. */
public interface PaymentGateway {
  String provider();

  record PaymentLink(String id, String url, OffsetDateTime expiresAt) {}

  record LinkRequest(String jobId, int amountInr, String description, String customerName, String customerEmail, String callbackUrl) {}

  record WebhookEvent(String linkId, String jobId, int amountInr, String paymentId, String method) {}

  PaymentLink createPaymentLink(LinkRequest request);

  /** The customer can no longer pay this link. A link that is already paid or closed is fine. */
  void cancelPaymentLink(String linkId);

  /** Checks the provider's signature on the raw webhook body. */
  boolean verifyWebhook(byte[] rawBody, String signature);

  /** A paid link, or null for events this platform does not act on. */
  WebhookEvent parseWebhook(byte[] rawBody);

  /** Default until PAYMENT_PROVIDER is set: no links, and every webhook is refused. */
  final class NotConfigured implements PaymentGateway {
    public String provider() { return "none"; }

    public PaymentLink createPaymentLink(LinkRequest request) {
      throw new GatewayError(503, "not-configured", "Payment gateway is not configured", "Payment gateway has no provider configured yet. See backend/monolith/README.md.");
    }

    public void cancelPaymentLink(String linkId) {}

    public boolean verifyWebhook(byte[] rawBody, String signature) { return false; }

    public WebhookEvent parseWebhook(byte[] rawBody) { return null; }
  }

  class GatewayError extends RuntimeException {
    private final int status;
    private final String code;
    private final String title;

    public GatewayError(int status, String code, String title, String detail) {
      super(detail);
      this.status = status;
      this.code = code;
      this.title = title;
    }

    public int status() { return status; }
    public String code() { return code; }
    public String title() { return title; }
  }
}
