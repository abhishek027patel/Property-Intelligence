package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.Pricing;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/** Runs the shared cases in packages/domain/test/vectors/pricing.json (the TypeScript rules pass the same file). */
class PricingRulesTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final JsonNode VECTORS = load();

  private static JsonNode load() {
    try {
      return MAPPER.readTree(Path.of("..", "..", "..", "packages", "domain", "test", "vectors", "pricing.json").toFile());
    } catch (tools.jackson.core.JacksonException e) {
      throw new IllegalStateException("Shared rule cases not found; run the tests from the service directory", e);
    }
  }

  private static Stream<JsonNode> cases(String rule) {
    return StreamSupport.stream(VECTORS.path(rule).spliterator(), false);
  }

  @TestFactory
  Stream<DynamicTest> quote() {
    Pricing.Settings settings = Pricing.Settings.from(VECTORS);
    return cases("quote").map(c -> DynamicTest.dynamicTest(c.path("name").asString(), () -> {
      Map<String, Integer> uses = new HashMap<>();
      c.path("uses").properties().forEach(e -> uses.put(e.getKey(), e.getValue().asInt()));
      Pricing.Quote q = Pricing.quote(settings, uses, c.path("product").asString(), c.path("city").asString(),
          c.path("coupon").isNull() ? null : c.path("coupon").asString(), VECTORS.path("at").asString());
      JsonNode expected = c.path("expected");
      if (expected.has("problem")) {
        assertThat(q.problem()).isEqualTo(expected.path("problem").asString());
        return;
      }
      assertThat(q.problem()).isNull();
      JsonNode actual = MAPPER.valueToTree(Pricing.view(q));
      assertThat(actual).isEqualTo(expected);
    }));
  }

  @TestFactory
  Stream<DynamicTest> cityServed() {
    return cases("cityServed").map(c -> DynamicTest.dynamicTest(c.path("city").asString(), () -> {
      List<String> cities = new ArrayList<>();
      c.path("cities").forEach(x -> cities.add(x.asString()));
      assertThat(Pricing.cityServed(cities, c.path("city").asString())).isEqualTo(c.path("expected").asBoolean());
    }));
  }

  @Test
  void beforeAnyAdminSavesTheDefaultsApply() {
    Pricing.Settings d = Pricing.Settings.defaults();
    assertThat(d.products()).extracting(Pricing.Product::name).contains("Inspection + Report", "Digital Review");
    assertThat(d.features().bookings()).isTrue();
    assertThat(Pricing.cityServed(d.cities(), "Anywhere")).isTrue();
  }
}
