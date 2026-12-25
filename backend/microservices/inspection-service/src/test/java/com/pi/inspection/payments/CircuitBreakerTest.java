package com.pi.inspection.payments;

import static org.assertj.core.api.Assertions.assertThat;

import com.pi.inspection.payments.PaymentGateway.GatewayError;
import com.pi.inspection.payments.PaymentGateway.LinkRequest;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class CircuitBreakerTest {
  private final AtomicLong now = new AtomicLong(1_000_000);
  private final CircuitBreaker breaker = new CircuitBreaker(now::get);

  private void calls(int times, boolean failed) {
    for (int i = 0; i < times; i++) breaker.done(breaker.enter(), failed);
  }

  @Test
  void fiveFailuresPauseItAndOneCallTriesAgain() {
    calls(5, true);
    assertThat(breaker.enter()).isNull();
    now.addAndGet(30_000);
    Long trial = breaker.enter();
    assertThat(trial).isNotNull();
    assertThat(breaker.enter()).as("only one call tries").isNull();
    breaker.done(trial, true);
    assertThat(breaker.enter()).isNull();
    now.addAndGet(30_000);
    breaker.done(breaker.enter(), false);
    assertThat(breaker.enter()).isNotNull();
  }

  @Test
  void aFewFailuresAmongGoodAnswersOrLongAgoDoNotPauseIt() {
    for (int i = 0; i < 30; i++) calls(1, i % 3 == 0);
    assertThat(breaker.enter()).isNotNull();
    for (int i = 0; i < 12; i++) {
      calls(1, true);
      now.addAndGet(20_000);
    }
    assertThat(breaker.enter()).isNotNull();
  }

  @Test
  void aSlowCallFromBeforeThePauseDoesNotEndIt() {
    Long slow = breaker.enter();
    calls(5, true);
    breaker.done(slow, false);
    assertThat(breaker.enter()).isNull();
  }

  private static String link(RazorpayGateway gateway) {
    try {
      gateway.createPaymentLink(new LinkRequest("JOB-1", 14900, "Inspection", "Asha", null, "https://app.test"));
      return "ok";
    } catch (GatewayError e) {
      return e.status() + " " + e.code();
    }
  }

  @Test
  void aPaymentProviderThatIsDownIsNotAskedButOneThatRefusesIs() throws Exception {
    AtomicInteger asked = new AtomicInteger();
    AtomicInteger answer = new AtomicInteger(500);
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", x -> {
      asked.incrementAndGet();
      x.sendResponseHeaders(answer.get(), -1);
      x.close();
    });
    server.start();
    try {
      String url = "http://127.0.0.1:" + server.getAddress().getPort();
      RazorpayGateway down = new RazorpayGateway("k", "s", "w", url, HttpClient.newHttpClient(), new ObjectMapper());
      for (int i = 0; i < 5; i++) assertThat(link(down)).isEqualTo("502 payment-provider-error");
      assertThat(link(down)).isEqualTo("504 payment-provider-unreachable");
      assertThat(asked).hasValue(5);
      answer.set(401);
      asked.set(0);
      RazorpayGateway refusing = new RazorpayGateway("k", "s", "w", url, HttpClient.newHttpClient(), new ObjectMapper());
      for (int i = 0; i < 7; i++) assertThat(link(refusing)).isEqualTo("502 payment-provider-error");
      assertThat(asked).hasValue(7);
    } finally {
      server.stop(0);
    }
  }
}
