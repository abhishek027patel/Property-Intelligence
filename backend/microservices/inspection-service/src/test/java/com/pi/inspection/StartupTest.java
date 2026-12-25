package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.readmodel.UpstreamEventsListener;
import com.pi.inspection.security.Defaults;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.kafka.core.KafkaTemplate;

/**
 * The whole service on a real, empty PostgreSQL: migrations, JSON in and out, stored JSON, health. The other tests build
 * their objects by hand, so only this one notices when a library stops being set up at start. Needs DATABASE_URL (CI has one).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "STARTUP_TEST", matches = "true")
class StartupTest {
  @Value("${local.server.port}") int port;
  @Autowired UpstreamEventsListener events;
  @Autowired KafkaTemplate<String, String> kafka;
  private final ObjectMapper json = new ObjectMapper();

  private HttpResponse<String> call(String role, String id, String method, String path, String body) throws Exception {
    HttpRequest.Builder r = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("X-Actor-Role", role)
        .header("X-Actor-Id", id).header("X-Actor-Name", "Person " + id).header("content-type", "application/json");
    return HttpClient.newHttpClient().send(r.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build(),
        HttpResponse.BodyHandlers.ofString());
  }

  private JsonNode ok(int status, HttpResponse<String> res) throws Exception {
    assertThat(res.statusCode()).as(res.body()).isEqualTo(status);
    return json.readTree(res.body());
  }

  @Test
  void aBookingUntilTheInspectorSeesIt() throws Exception {
    assertThat(call("operations", "ops", "GET", "/actuator/health", null).body()).contains("\"status\":\"UP\"");
    assertThat(kafka).isNotNull();
    events.onMessage("""
        {"eventType":"PropertyCreated","payload":{"propertyId":"PI-START","title":"2 BHK Apartment","location":"Indore","type":"Apartment",
         "createdBy":"cust-start","address":"12 MG Road, Indore"}}""");
    events.onMessage("""
        {"eventType":"ConsentRecorded","payload":{"customerId":"cust-start","purpose":"service","granted":true,"termsVersion":"%s",
         "privacyNoticeVersion":"%s","at":"2026-12-25T10:00:00Z"}}""".formatted(Defaults.TERMS_VERSION, Defaults.PRIVACY_NOTICE_VERSION));

    String product = Defaults.PRODUCT_PRICES.keySet().stream().filter(p -> p.contains("Inspection")).findFirst().orElseThrow();
    JsonNode job = ok(201, call("customer", "cust-start", "POST", "/v1/properties/PI-START/inspection-requests",
        "{\"product\":\"" + product + "\",\"preferredDates\":[\"2027-01-05\"],\"phone\":\"9876543210\",\"whatsappOptIn\":true,\"unknown\":1}"));
    assertThat(job.path("priceInr").asInt()).isEqualTo(Defaults.PRODUCT_PRICES.get(product));
    assertThat(job.path("requestedAt").asString()).as("a time is text, not a number").matches("\\d{4}-\\d\\d-\\d\\dT.*");
    assertThat(job.path("scheduledAt").isNull()).isTrue();
    String jobPath = "/v1/ops/jobs/" + job.path("id").asString();

    JsonNode inspector = ok(201, call("platform_admin", "admin", "POST", "/v1/admin/inspectors", """
        {"id":"INS-90","name":"Ravi Kumar","cities":["Indore"],"qualifications":["Civil engineer"],"active":true,"userId":"kc-ravi",
         "unavailable":[{"from":"2027-01-01","to":"2027-01-02","reason":"Leave"}],"dailyCapacity":2}"""));
    assertThat(inspector.path("unavailable").get(0).path("from").asString()).isEqualTo("2027-01-01");

    ok(422, call("operations", "ops", "POST", jobPath + "/actions", "{\"type\":\"MARK_PAID\"}"));
    JsonNode paid = ok(201, call("operations", "ops", "POST", "/v1/admin/payments", "{\"jobId\":\"" + job.path("id").asString()
        + "\",\"kind\":\"PAYMENT\",\"amountInr\":" + job.path("priceInr").asInt() + ",\"method\":\"UPI\",\"reference\":\"UTR-1\"}"));
    assertThat(paid.path("record").path("id").asString()).matches("PAY-[0-9a-f]{32}");
    assertThat(paid.path("job").path("payment").asString()).isEqualTo("PAID");
    JsonNode wrong = ok(400, call("operations", "ops", "POST", jobPath + "/actions", "{\"type\":\"SCHEDULE\"}"));
    assertThat(wrong.path("type").asString()).endsWith("/validation");
    assertThat(wrong.path("errors").size()).isEqualTo(2);
    assertThat(ok(200, call("operations", "ops", "GET", "/v1/ops/jobs?view=current", null)).size()).as("no sample jobs in a new database").isEqualTo(1);
    assertThat(call("operations", "ops", "POST", jobPath + "/actions", "{\"type\":\"NO_SUCH_ACTION\"}").statusCode()).isEqualTo(400);
    HttpResponse<String> scheduled = call("operations", "ops", "POST", jobPath + "/actions",
        "{\"type\":\"SCHEDULE\",\"inspectorId\":\"INS-90\",\"scheduledAt\":\"2027-01-05T10:00:00+05:30\"}");
    assertThat(ok(200, scheduled).path("status").asString()).isEqualTo("SCHEDULED");
    assertThat(scheduled.headers().firstValue("X-Audit-Detail")).isPresent();

    // Read back from the database, not from the request that wrote it.
    JsonNode stored = ok(200, call("operations", "ops", "GET", jobPath, null));
    assertThat(stored.path("audit").size()).isEqualTo(3);
    assertThat(stored.path("audit").get(0).path("at").asString()).matches("\\d{4}-\\d\\d-\\d\\dT.*");
    assertThat(java.time.OffsetDateTime.parse(stored.path("scheduledAt").asString()).toInstant()).isEqualTo(java.time.Instant.parse("2027-01-05T04:30:00Z"));
    assertThat(ok(200, call("operations", "ops", "GET", "/v1/ops/jobs?status=SCHEDULED", null)).size()).isEqualTo(1);
    assertThat(stored.has("address")).as("the address is for the inspector's app").isFalse();

    assertThat(ok(200, call("inspector", "kc-ravi", "GET", "/v1/inspector/jobs", null)).size()).isEqualTo(1);
    assertThat(call("inspector", "kc-other", "GET", jobPath.replace("/ops/", "/inspector/") + "/checklist", null).statusCode()).isEqualTo(404);
    ok(200, call("inspector", "kc-ravi", "GET", jobPath.replace("/ops/", "/inspector/") + "/checklist", null));
    assertThat(ok(200, call("qa", "qa", "GET", "/v1/admin/checklists", null)).get(0).path("itemCount").asInt()).isPositive();
    assertThat(ok(200, call("qa", "qa", "GET", "/v1/admin/checklists/RES-V0", null)).path("items").isEmpty()).isFalse();
  }

  @Test
  void aProblemKeepsItsShape() throws Exception {
    HttpResponse<String> res = call("operations", "ops", "POST", "/v1/admin/inspectors", "{\"id\":\"INS-91\"}");
    assertThat(res.statusCode()).isIn(400, 403, 422);
    assertThat(res.headers().firstValue("content-type").orElse("")).startsWith("application/problem+json");
    assertThat(json.readTree(res.body()).path("status").asInt()).isEqualTo(res.statusCode());
  }
}
