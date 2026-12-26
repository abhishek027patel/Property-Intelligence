package com.pi.inspection.payments;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Razorpay Payment Links (India: UPI, cards, net banking, wallets), plain HTTPS without an SDK — the same calls as the
 * monolith's razorpay.ts. Create: POST /v1/payment_links (paise, reference_id = job id and a part that makes it unique: Razorpay takes each once). Confirm: webhook
 * payment_link.paid, HMAC-SHA256 of the raw body in X-Razorpay-Signature. Keys come only from the environment and never
 * appear in errors.
 */
public class RazorpayGateway implements PaymentGateway {
  private final String keyId;
  private final String keySecret;
  private final String webhookSecret;
  private final String baseUrl;
  private final HttpClient http;
  private final ObjectMapper mapper;
  private final CircuitBreaker breaker = new CircuitBreaker();

  public RazorpayGateway(String keyId, String keySecret, String webhookSecret, String baseUrl, HttpClient http, ObjectMapper mapper) {
    this.keyId = keyId;
    this.keySecret = keySecret;
    this.webhookSecret = webhookSecret;
    this.baseUrl = (baseUrl == null || baseUrl.isBlank() ? "https://api.razorpay.com" : baseUrl).replaceAll("/$", "");
    this.http = http;
    this.mapper = mapper;
  }

  public String provider() { return "razorpay"; }

  public PaymentLink createPaymentLink(LinkRequest in) {
    ObjectNode body = mapper.createObjectNode().put("amount", (long) in.amountInr() * 100).put("currency", "INR").put("accept_partial", false)
        .put("reference_id", in.jobId() + "." + java.util.UUID.randomUUID().toString().substring(24)).put("description", in.description().substring(0, Math.min(2048, in.description().length())));
    ObjectNode customer = body.putObject("customer").put("name", in.customerName().substring(0, Math.min(100, in.customerName().length())));
    if (in.customerEmail() != null) customer.put("email", in.customerEmail());
    body.putObject("notify").put("sms", false).put("email", false);
    body.put("reminder_enable", false).put("expire_by", Instant.now().getEpochSecond() + 7 * 24 * 3600)
        .put("callback_url", in.callbackUrl()).put("callback_method", "get");
    HttpResponse<String> res = post("/v1/payment_links", mapper.writeValueAsString(body));
    if (res.statusCode() / 100 != 2) {
      throw new GatewayError(502, "payment-provider-error", "Payment provider error",
          res.statusCode() == 401 ? "The payment provider rejected the API keys." : "The payment provider returned " + res.statusCode() + ".");
    }
    try {
      JsonNode data = mapper.readTree(res.body());
      if (!data.hasNonNull("id") || !data.hasNonNull("short_url")) throw new GatewayError(502, "payment-provider-error", "Payment provider error", "Unexpected response.");
      OffsetDateTime expires = data.hasNonNull("expire_by") ? OffsetDateTime.ofInstant(Instant.ofEpochSecond(data.get("expire_by").asLong()), ZoneOffset.UTC) : null;
      return new PaymentLink(data.get("id").asString(), data.get("short_url").asString(), expires);
    } catch (JacksonException e) {
      throw new GatewayError(502, "payment-provider-error", "Payment provider error", "Unexpected response.");
    }
  }

  public void cancelPaymentLink(String linkId) {
    int status = post("/v1/payment_links/" + URLEncoder.encode(linkId, StandardCharsets.UTF_8) + "/cancel", "").statusCode();
    if (status / 100 != 2) throw new GatewayError(502, "payment-provider-error", "Payment provider error", "The payment link could not be cancelled (" + status + ").");
  }

  /** One call to the provider, through the circuit breaker and within a time limit. */
  private HttpResponse<String> post(String path, String json) {
    Long ticket = breaker.enter();
    if (ticket == null) throw new GatewayError(504, "payment-provider-unreachable", "Payment provider did not respond", null);
    boolean failed = true;
    try {
      HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(baseUrl + path)).timeout(Duration.ofSeconds(20))
          .header("content-type", "application/json")
          .header("authorization", "Basic " + Base64.getEncoder().encodeToString((keyId + ":" + keySecret).getBytes(StandardCharsets.UTF_8)))
          .POST(HttpRequest.BodyPublishers.ofString(json)).build(), HttpResponse.BodyHandlers.ofString());
      failed = res.statusCode() >= 500 || res.statusCode() == 429;
      return res;
    } catch (IOException e) {
      throw new GatewayError(504, "payment-provider-unreachable", "Payment provider did not respond", null);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new GatewayError(504, "payment-provider-unreachable", "Payment provider did not respond", null);
    } finally {
      breaker.done(ticket, failed);
    }
  }

  public boolean verifyWebhook(byte[] rawBody, String signature) {
    if (signature == null || signature.isEmpty()) return false;
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      byte[] expected = HexFormat.of().formatHex(mac.doFinal(rawBody)).getBytes(StandardCharsets.UTF_8);
      return MessageDigest.isEqual(expected, signature.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException | InvalidKeyException e) {
      throw new IllegalStateException(e);
    }
  }

  public WebhookEvent parseWebhook(byte[] rawBody) {
    JsonNode b;
    try {
      b = mapper.readTree(rawBody);
    } catch (JacksonException e) {
      return null;
    }
    if (!"payment_link.paid".equals(b.path("event").asString())) return null;
    JsonNode link = b.path("payload").path("payment_link").path("entity");
    if (!link.hasNonNull("id") || !link.hasNonNull("reference_id")) return null;
    JsonNode payment = b.path("payload").path("payment").path("entity");
    return new WebhookEvent(link.get("id").asString(), link.get("reference_id").asString().split("\\.")[0], (int) Math.round(link.path("amount_paid").asDouble(0) / 100),
        payment.hasNonNull("id") ? payment.get("id").asString() : link.get("id").asString(), payment.hasNonNull("method") ? payment.get("method").asString() : null);
  }
}
