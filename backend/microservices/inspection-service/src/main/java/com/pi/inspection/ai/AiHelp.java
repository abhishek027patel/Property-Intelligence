package com.pi.inspection.ai;

import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.payments.CircuitBreaker;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Questions to ai-service, over /internal with INTERNAL_TOKEN: it alone knows the model provider, checks that a feature is
 * released, and checks and logs every answer. A refusal comes back in its own words, so staff see why.
 */
@Component
public class AiHelp {
  private final String url;
  private final String token;
  private final ObjectMapper mapper;
  private final CircuitBreaker breaker = new CircuitBreaker();
  private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(5)).build();

  public AiHelp(@Value("${AI_SERVICE_URL:http://localhost:8085}") String url, @Value("${INTERNAL_TOKEN:}") String token, ObjectMapper mapper) {
    this.url = url.replaceAll("/+$", "");
    this.token = token;
    this.mapper = mapper;
  }

  /** Refuses in the words of the feature while it has not passed its evaluation. */
  public void requireReleased(String feature) {
    send(HttpRequest.newBuilder(URI.create(url + "/internal/ai/" + feature)).timeout(Duration.ofSeconds(10)).GET());
  }

  public JsonNode ask(String feature, Object question) {
    return send(HttpRequest.newBuilder(URI.create(url + "/internal/ai/" + feature)).timeout(Duration.ofSeconds(75)).header("content-type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(question))));
  }

  private JsonNode send(HttpRequest.Builder request) {
    Long ticket = breaker.enter();
    if (ticket == null) throw away();
    boolean silent = true;
    HttpResponse<String> res;
    try {
      res = http.send(request.header("X-Internal-Token", token).build(), HttpResponse.BodyHandlers.ofString());
      silent = false; // an answer, even a refusal, means that it works
    } catch (IOException e) {
      throw away();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw away();
    } finally {
      breaker.done(ticket, silent);
    }
    JsonNode body;
    try {
      body = mapper.readTree(res.body());
    } catch (JacksonException e) {
      throw away();
    }
    if (res.statusCode() < 400) return body;
    String type = body.path("type").asString("");
    HttpStatus status = HttpStatus.resolve(res.statusCode());
    // 400 and 403 are our own mistake, not something the reader can act on.
    if (type.isEmpty() || status == null || status == HttpStatus.BAD_REQUEST || status == HttpStatus.FORBIDDEN) throw away();
    throw new ApiProblem(status, type.substring(type.lastIndexOf('/') + 1), body.path("title").asString(""), body.path("detail").asString(""));
  }

  private static ApiProblem away() {
    return new ApiProblem(HttpStatus.SERVICE_UNAVAILABLE, "service-unavailable", "This is not available right now", "The ai service did not answer. Try again in a minute.");
  }
}
