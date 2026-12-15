package com.pi.inspection.payments;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** PAYMENT_PROVIDER: "razorpay" (needs the three RAZORPAY_* settings) or unset — same settings as the monolith. */
@Configuration
public class PaymentConfig {
  @Bean
  PaymentGateway paymentGateway(@Value("${app.payments.provider:}") String provider, @Value("${RAZORPAY_KEY_ID:}") String keyId,
      @Value("${RAZORPAY_KEY_SECRET:}") String keySecret, @Value("${RAZORPAY_WEBHOOK_SECRET:}") String webhookSecret,
      @Value("${RAZORPAY_BASE_URL:}") String baseUrl, ObjectMapper mapper) {
    if (provider.isBlank()) return new PaymentGateway.NotConfigured();
    if (!provider.equals("razorpay")) throw new IllegalStateException("PAYMENT_PROVIDER must be \"razorpay\" or unset, got \"" + provider + "\"");
    List<String> missing = new java.util.ArrayList<>();
    if (keyId.isBlank()) missing.add("RAZORPAY_KEY_ID");
    if (keySecret.isBlank()) missing.add("RAZORPAY_KEY_SECRET");
    if (webhookSecret.isBlank()) missing.add("RAZORPAY_WEBHOOK_SECRET");
    if (!missing.isEmpty()) throw new IllegalStateException("PAYMENT_PROVIDER=razorpay needs " + String.join(", ", missing));
    return new RazorpayGateway(keyId, keySecret, webhookSecret, baseUrl,
        HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build(), mapper);
  }
}
