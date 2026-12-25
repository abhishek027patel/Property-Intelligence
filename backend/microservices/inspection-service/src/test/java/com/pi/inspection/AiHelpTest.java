package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.pi.inspection.ai.AiHelp;
import com.pi.inspection.api.ApiProblem;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/** What staff read when ai-service refuses, and what happens when it does not answer. */
class AiHelpTest {
  private HttpServer server;
  private int status = 200;
  private String answer = "{\"summary\":\"ok\"}";
  private String token;
  private AiHelp help;

  @BeforeEach
  void start() throws Exception {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/internal/ai/", exchange -> {
      token = exchange.getRequestHeaders().getFirst("X-Internal-Token");
      byte[] body = answer.getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(status, body.length);
      exchange.getResponseBody().write(body);
      exchange.close();
    });
    server.start();
    help = new AiHelp("http://127.0.0.1:" + server.getAddress().getPort() + "/", "secret", new ObjectMapper());
  }

  @AfterEach
  void stop() {
    server.stop(0);
  }

  private ApiProblem refusal() {
    return catchThrowableOfType(ApiProblem.class, () -> help.requireReleased("report-draft"));
  }

  @Test
  void anAnswerAndARefusalInItsOwnWords() {
    assertThat(help.ask("report-draft", Map.of("draft", Map.of())).path("summary").asString()).isEqualTo("ok");
    assertThat(token).isEqualTo("secret");
    status = 503;
    answer = "{\"type\":\"https://x/problems/ai-not-released\",\"title\":\"AI report drafting is not released\",\"detail\":\"Write the report by hand.\"}";
    assertThat(refusal().code()).isEqualTo("ai-not-released");
    assertThat(refusal().getMessage()).contains("by hand");
    status = 403;
    assertThat(refusal().code()).as("our own mistake is not shown").isEqualTo("service-unavailable");
  }

  @Test
  void silenceIsSaidPlainlyAndSoonNotWaitedForAnyMore() {
    server.stop(0);
    AtomicInteger refused = new AtomicInteger();
    for (int i = 0; i < 7; i++) if (refusal().code().equals("service-unavailable")) refused.incrementAndGet();
    assertThat(refused.get()).isEqualTo(7);
  }
}
