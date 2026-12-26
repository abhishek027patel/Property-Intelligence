package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.pi.property.outbox.OutboxRepository;
import com.pi.property.readmodel.BackofficeEventsListener;
import com.pi.property.readmodel.InspectionEventsListener;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;

/**
 * The whole service on a real, empty PostgreSQL: migrations, JSON in and out, stored JSON, health. The other tests build
 * their objects by hand, so only this one notices when a library stops being set up at start. Needs DATABASE_URL (CI has one).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@EnabledIfEnvironmentVariable(named = "STARTUP_TEST", matches = "true")
class StartupTest {
  private static final String INTAKE = """
      {"sourceMode":"address","source":"%s","propertyType":"Apartment","intent":"Considering purchase","city":"Indore","bedrooms":"2",
       "somethingNew":1,"consent":{"authorisedToShare":%s,"acceptedAt":"2026-12-25T10:00:00+05:30"}}""";

  @Value("${local.server.port}") int port;
  @Autowired OutboxRepository outbox;
  @Autowired InspectionEventsListener events;
  @Autowired BackofficeEventsListener backoffice;
  @Autowired JdbcTemplate jdbc;
  @Autowired KafkaTemplate<String, String> kafka;
  private final ObjectMapper json = new ObjectMapper();

  private HttpResponse<String> call(String method, String path, String body) throws Exception {
    return as("customer", "cust-start", method, path, body);
  }

  private HttpResponse<String> as(String role, String who, String method, String path, String body) throws Exception {
    HttpRequest.Builder r = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).header("X-Actor-Role", role)
        .header("X-Actor-Id", who).header("X-Actor-Name", "Asha").header("content-type", "application/json");
    return HttpClient.newHttpClient().send(r.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build(),
        HttpResponse.BodyHandlers.ofString());
  }

  @Test
  void aPropertyFromIntakeToItsJobs() throws Exception {
    assertThat(call("GET", "/actuator/health", null).body()).contains("\"status\":\"UP\"");
    assertThat(kafka).isNotNull();

    HttpResponse<String> created = call("POST", "/v1/properties", INTAKE.formatted("12 MG Road, Indore", true));
    assertThat(created.statusCode()).as(created.body()).isEqualTo(201);
    String id = json.readTree(created.body()).path("id").asString();
    assertThat(created.headers().firstValue("location")).hasValue("/v1/properties/" + id + "/workspace");
    assertThat(call("POST", "/v1/properties", INTAKE.formatted("Another road", false)).statusCode()).isEqualTo(400);
    HttpResponse<String> broken = call("POST", "/v1/properties", "{");
    assertThat(broken.statusCode()).isEqualTo(400);
    assertThat(broken.headers().firstValue("content-type").orElse("")).startsWith("application/problem+json");
    assertThat(json.readTree(broken.body()).path("type").asString()).endsWith("/invalid-json");
    HttpResponse<String> again = call("POST", "/v1/properties", INTAKE.formatted("12 MG Road, Indore", true));
    assertThat(again.statusCode()).isEqualTo(409);
    assertThat(json.readTree(again.body()).path("type").asString()).endsWith("/possible-duplicate");

    var event = outbox.findTop100ByPublishedAtIsNullOrderByIdAsc().stream().filter(e -> e.getAggregateId().equals(id)).findFirst().orElseThrow();
    assertThat(event.getEventType()).isEqualTo("PropertyCreated");

    events.onMessage("""
        {"eventType":"InspectionRequested","payload":{"jobId":"JOB-START","propertyId":"%s","product":"Inspection + Report","priceInr":14900,
         "status":"REQUESTED","payment":"PENDING","requestedAt":"2026-12-25T10:05:00Z","scheduledAt":null,"offer":null,"listPriceInr":null}}""".formatted(id));
    JsonNode mine = json.readTree(call("GET", "/v1/me/properties", null).body()).get(0);
    assertThat(mine.path("createdAt").asString()).as("a time is text, not a number").matches("\\d{4}-\\d\\d-\\d\\dT.*");
    assertThat(mine.path("jobs").get(0).path("priceInr").asInt()).isEqualTo(14900);
    assertThat(mine.path("jobs").get(0).path("scheduledAt").isNull()).isTrue();
    assertThat(mine.path("jobs").get(0).path("offer").isNull()).isTrue();
    assertThat(json.readTree(call("GET", "/v1/properties/" + id, null).body()).has("mergedInto")).isFalse();
    assertThat(call("GET", "/v1/properties/PI-IND-2026-000000", null).statusCode()).isEqualTo(404);
  }

  @Test
  void aDeliveredReportIsStoredAndRead() throws Exception {
    assertThat(json.readTree(call("GET", "/v1/properties/PI-IND-2026-000184/workspace", null).body()).path("isSample").asBoolean()).isTrue();
    String id = json.readTree(call("POST", "/v1/properties", INTAKE.formatted("14 MG Road, Indore", true)).body()).path("id").asString();
    events.onMessage("""
        {"eventType":"ReportPublished","payload":{"propertyId":"%s","workspace":{"isSample":false,"report":{"title":"Report"},"cost":1.50}}}""".formatted(id));
    JsonNode w = json.readTree(call("GET", "/v1/properties/" + id + "/workspace", null).body());
    assertThat(w.path("report").path("documentCount").asInt()).isZero();
    assertThat(w.path("records").path("missingDocuments").isEmpty()).isFalse();
  }

  private JsonNode ok(int status, HttpResponse<String> res) {
    assertThat(res.statusCode()).as(res.body()).isEqualTo(status);
    return json.readTree(res.body());
  }

  @Test
  void thePassportFromAnEntryToASharedLink() throws Exception {
    String home = "/v1/properties/" + ok(201, call("POST", "/v1/properties", INTAKE.formatted("16 MG Road, Indore", true))).path("id").asString();
    String share = "{\"recipientName\":\"Meera\",\"relationship\":\"Buyer\",\"scope\":\"PASSPORT_AND_REPORT\",\"includeDocuments\":false,\"days\":7,\"consent\":true}";
    ok(409, call("POST", home + "/passport/shares", share));
    events.onMessage("""
        {"eventType":"ReportPublished","payload":{"propertyId":"%s","workspace":{"isSample":false,"property":{"id":"P"},
         "report":{"issuedAt":"2026-12-25","findings":[{"id":"F-1","evidence":[{"id":"EV-1"}]}]},
         "records":{"passport":[{"id":"PE-R","date":"2026-12-20","title":"Inspection","documents":[]}]}}}}""".formatted(home.substring(15)));

    JsonNode entry = ok(201, call("POST", home + "/passport/entries",
        "{\"date\":\"2025-11-03\",\"kind\":\"Repair\",\"title\":\"Roof repaired\",\"provider\":null,\"actualCost\":42000,\"warranty\":\" \",\"documentIds\":[]}"));
    assertThat(entry.path("actualCost").asInt()).isEqualTo(42000);
    assertThat(entry.path("warranty").isNull()).isTrue();
    JsonNode passport = ok(200, call("GET", home + "/workspace", null)).path("records").path("passport");
    assertThat(passport.get(0).path("id").asString()).isEqualTo(entry.path("id").asString());
    ok(422, as("qa", "qa-1", "PUT", "/v1/admin/passport/entries/" + entry.path("id").asString() + "/verification", "{\"level\":\"DOCUMENT_RECORDED\",\"note\":\"Invoice seen\"}"));

    String asked = ok(201, call("POST", home + "/passport/corrections", "{\"eventId\":\"PE-R\",\"text\":\"The inspection was on 21 December.\",\"documentIds\":[]}")).path("id").asString();
    ok(422, call("POST", home + "/passport/corrections", "{\"eventId\":\"PE-R\",\"text\":\"The inspection was on 21 December.\",\"documentIds\":[]}"));
    ok(200, as("qa", "qa-1", "POST", "/v1/admin/passport/corrections/" + asked + "/decision", "{\"decision\":\"ACCEPTED\",\"note\":\"Inspected on 21 December.\"}"));

    JsonNode made = ok(201, call("POST", home + "/passport/shares", share));
    assertThat(made.toString()).doesNotContain("tokenHash");
    String link = "/v1" + made.path("url").asString().replaceFirst("^https?://[^/]+", "");
    JsonNode seen = ok(200, HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + link)).build(), HttpResponse.BodyHandlers.ofString()));
    assertThat(seen.path("passport").get(0).path("corrections").get(0).path("text").asString()).isEqualTo("Inspected on 21 December.");
    assertThat(seen.path("report").path("findings").get(0).path("evidenceCount").asInt()).isEqualTo(1);
    assertThat(seen.toString()).doesNotContain("EV-1").doesNotContain("cust-start");
    assertThat(ok(200, call("GET", home + "/passport/shares", null)).get(0).path("viewCount").asInt()).isEqualTo(1);
    ok(200, call("POST", home + "/passport/shares/" + made.path("share").path("id").asString() + "/revoke", null));
    assertThat(as("customer", "x", "GET", link, null).statusCode()).isEqualTo(410);
    assertThat(as("customer", "cust-other", "GET", home + "/passport/shares", null).statusCode()).isEqualTo(404);
  }

  @Test
  void aVendorsConfirmedWorkJoinsThePassportOnceAndMovesWithAMerge() throws Exception {
    String id = ok(201, call("POST", "/v1/properties", INTAKE.formatted("19 MG Road, Indore", true))).path("id").asString();
    String kept = ok(201, call("POST", "/v1/properties", INTAKE.formatted("20 MG Road, Indore", true))).path("id").asString();
    backoffice.onMessage("{\"eventType\":\"QuoteRequested\",\"payload\":{\"requestId\":\"QR-1\",\"propertyId\":\"%s\"}}".formatted(id));
    backoffice.onMessage("{\"eventType\":\"VendorQuoteAccepted\",\"payload\":{\"projectId\":\"PRJ-1\",\"propertyId\":\"%s\"}}".formatted(id));
    backoffice.onMessage("{\"eventType\":\"QuoteRequested\",\"payload\":{\"requestId\":\"QR-2\",\"propertyId\":null}}");
    String done = """
        {"eventType":"VendorWorkConfirmed","payload":{"projectId":"PRJ-1","propertyId":"%s","ownerId":"cust-start","entryId":"PE-PRJ-1","date":"2026-12-20","kind":"Repair","title":"Fix the damp wall",
         "provider":"Sample Works","actualCost":28320,"warranty":"12 months, until 2027-12-20: Leaks","createdAt":"2026-12-20T06:00:00.000Z"}}""".formatted(id);
    backoffice.onMessage(done);
    backoffice.onMessage(done);
    backoffice.onDesignMessage("{\"eventType\":\"DesignCreated\",\"payload\":{\"designId\":\"DES-1\",\"propertyId\":\"%s\"}}".formatted(id));
    backoffice.onDesignMessage("{\"eventType\":\"DesignCreated\",\"payload\":{\"designId\":\"DES-2\",\"propertyId\":\"%s\"}}".formatted(id));
    backoffice.onDesignMessage("{\"eventType\":\"DesignReportUnlinked\",\"payload\":{\"designId\":\"DES-2\"}}");
    backoffice.onDesignMessage("{\"eventType\":\"DesignDeleted\",\"payload\":{\"designId\":\"DES-NEVER-SEEN\"}}");
    JsonNode moved = ok(200, as("operations", "ops-1", "POST", "/v1/admin/properties/" + id + "/merge", "{\"into\":\"" + kept + "\"}")).path("moved");
    assertThat(moved.path("quoteRequests").asInt()).isEqualTo(1);
    assertThat(moved.path("projects").asInt()).isEqualTo(1);
    assertThat(moved.path("designs").asInt()).isEqualTo(1);
    assertThat(moved.path("passportEntries").asInt()).isEqualTo(1);
    // One that arrives after the merge goes to the record that is kept.
    backoffice.onMessage(done.replace("PRJ-1", "PRJ-2"));
    assertThat(jdbc.queryForList("select property_id, verification from (select property_id, body->>'verification' as verification from passport_entries where id like 'PE-PRJ-%') e"))
        .hasSize(2).allSatisfy(e -> assertThat(e).containsEntry("property_id", kept).containsEntry("verification", "OWNER_REPORTED"));
  }

  @Test
  void onlyTheBuyerSeesTheirFigures() throws Exception {
    String home = "/v1/properties/" + ok(201, call("POST", "/v1/properties", INTAKE.formatted("18 MG Road, Indore", true))).path("id").asString();
    ok(409, call("GET", home + "/decision", null));
    events.onMessage("""
        {"eventType":"ReportPublished","payload":{"propertyId":"%s","workspace":{"isSample":false,"report":{"confidence":{"band":"HIGH","basis":"All seen"},"reviewerLabel":"QA","findings":[]},
         "records":{"costs":{"lines":[],"ownership":[],"excluded":[],"negotiation":{"discussionPoints":[]}}}}}}""".formatted(home.substring(15)));
    String figures = "{\"askingPrice\":7800000,\"stampDutyPercent\":7.5,\"comparables\":[]}";
    JsonNode saved = ok(200, call("PUT", home + "/decision/inputs", figures));
    assertThat(saved.path("decision").path("cashNow").path("min").asLong()).isEqualTo(8_385_000);
    assertThat(ok(200, call("GET", home + "/decision", null)).path("inputs").path("askingPrice").asLong()).isEqualTo(7_800_000);
    assertThat(ok(200, call("GET", home + "/workspace", null)).path("records").path("costs").path("negotiation").path("askingPrice").asLong()).isEqualTo(7_800_000);
    assertThat(as("qa", "qa-1", "GET", home + "/workspace", null).body()).doesNotContain("7800000");
    ok(404, as("customer", "cust-other", "GET", home + "/decision", null));
  }
}
