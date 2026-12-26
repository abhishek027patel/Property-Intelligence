package com.pi.inspection.domain;

import tools.jackson.databind.JsonNode;
import com.pi.inspection.security.Defaults;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Dynamic pricing and site switches: a port of packages/domain/src/pricing.ts (quote) and site.ts (cityServed), with
 * the same shared cases (packages/domain/test/vectors/pricing.json). Configuration (document-service) owns the
 * settings; this service keeps the part it needs from SettingsChanged.
 */
public final class Pricing {
  public static final int MIN_PRICE_INR = 100;

  public record CityPrice(String city, int priceInr) {}

  public record Product(String name, boolean siteVisit, int priceInr, List<CityPrice> cityPrices, boolean available) {}

  public record Offer(String id, String label, String code, String kind, int value, List<String> products, List<String> cities,
      String validFrom, String validTo, Integer maxUses, boolean active) {}

  public record AppliedOffer(String id, String label, String code) {}

  /** A quote, or (when {@code problem} is set) why the product cannot be quoted. */
  public record Quote(String product, String city, int listPriceInr, int discountInr, int priceInr, AppliedOffer offer, String couponProblem,
      String problem) {
    static Quote refused(String problem) {
      return new Quote(null, null, 0, 0, 0, null, null, problem);
    }
  }

  public record Features(boolean bookings, boolean onlinePayments, boolean assistant, boolean documentUploads) {}

  /** The settings this service prices with. */
  public record Settings(List<Product> products, List<Offer> offers, List<String> cities, Features features) {
    /** Before any admin saves settings: the default products, no offers, every city, everything on. */
    public static Settings defaults() {
      List<Product> products = new ArrayList<>();
      Defaults.PRODUCT_PRICES.forEach((name, price) -> products.add(new Product(name, !name.equals("Digital Review"), price, List.of(), !name.equals("Digital Review"))));
      return new Settings(products, List.of(), List.of(), new Features(true, true, true, true));
    }

    /** From the SettingsChanged payload (or the stored copy of it); missing parts take the defaults. */
    public static Settings from(JsonNode s) {
      Settings d = defaults();
      List<Product> products = new ArrayList<>();
      for (JsonNode p : s.path("products")) {
        List<CityPrice> cityPrices = new ArrayList<>();
        for (JsonNode c : p.path("cityPrices")) cityPrices.add(new CityPrice(c.path("city").asString(), c.path("priceInr").asInt()));
        String name = p.path("name").asString();
        products.add(new Product(name, p.path("siteVisit").asBoolean(!name.equals("Digital Review")), p.path("priceInr").asInt(), cityPrices,
            p.path("available").asBoolean(true)));
      }
      List<Offer> offers = new ArrayList<>();
      for (JsonNode o : s.path("offers")) {
        offers.add(new Offer(o.path("id").asString(), o.path("label").asString(), text(o, "code"), o.path("kind").asString("PERCENT"), o.path("value").asInt(),
            strings(o.path("products")), strings(o.path("cities")), text(o, "validFrom"), text(o, "validTo"),
            o.hasNonNull("maxUses") ? o.get("maxUses").asInt() : null, o.path("active").asBoolean()));
      }
      JsonNode f = s.path("features");
      Features features = new Features(f.path("bookings").asBoolean(true), f.path("onlinePayments").asBoolean(true), f.path("assistant").asBoolean(true),
          f.path("documentUploads").asBoolean(true));
      return new Settings(s.has("products") ? products : d.products(), offers, strings(s.path("cities")), features);
    }
  }

  private Pricing() {}

  private static String text(JsonNode n, String field) {
    return n.hasNonNull(field) ? n.get(field).asString() : null;
  }

  private static List<String> strings(JsonNode array) {
    List<String> out = new ArrayList<>();
    for (JsonNode v : array) out.add(v.asString());
    return out;
  }

  /** Lower case with single spaces, as the TypeScript compares names and cities. */
  static String norm(String s) {
    return s.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
  }

  public static boolean sameCity(String a, String b) {
    return norm(a).equals(norm(b));
  }

  public static boolean cityServed(List<String> cities, String city) {
    return cities.isEmpty() || cities.stream().anyMatch(c -> sameCity(c, city));
  }

  public static Product findProduct(List<Product> products, String name) {
    return products.stream().filter(p -> norm(p.name()).equals(norm(name))).findFirst().orElse(null);
  }

  public static int listPrice(Product product, String city) {
    return product.cityPrices().stream().filter(c -> sameCity(c.city(), city)).map(CityPrice::priceInr).findFirst().orElse(product.priceInr());
  }

  /** Why the offer does not apply, or null when it does (ISO times compare as text, as in the TypeScript). */
  public static String offerProblem(Offer offer, String product, String city, String at, int uses) {
    if (!offer.active()) return "This code is not active.";
    if (offer.validFrom() != null && at.compareTo(offer.validFrom()) < 0) return "This code is not valid yet.";
    if (offer.validTo() != null && at.compareTo(offer.validTo()) > 0) return "This code has expired.";
    if (offer.maxUses() != null && uses >= offer.maxUses()) return "This code has been used up.";
    if (!offer.products().isEmpty() && offer.products().stream().noneMatch(p -> norm(p).equals(norm(product)))) return "This code does not apply to " + product + ".";
    if (!offer.cities().isEmpty() && offer.cities().stream().noneMatch(c -> sameCity(c, city))) return "This code does not apply in " + city.trim() + ".";
    return null;
  }

  public static int discountFor(Offer offer, int listPriceInr) {
    // Math.round in JavaScript rounds halves up, like Math.floor(x + 0.5).
    int raw = offer.kind().equals("PERCENT") ? (int) Math.floor((double) listPriceInr * offer.value() / 100 + 0.5) : offer.value();
    return Math.max(0, Math.min(raw, listPriceInr - MIN_PRICE_INR));
  }

  public static Quote quote(Settings settings, Map<String, Integer> uses, String productName, String city, String coupon, String at) {
    Product product = findProduct(settings.products(), productName);
    if (product == null || !product.available()) return Quote.refused("This product is not available right now.");
    int list = listPrice(product, city);
    List<Offer> candidates = new ArrayList<>();
    for (Offer o : settings.offers()) {
      if (o.code() == null && offerProblem(o, product.name(), city, at, uses.getOrDefault(o.id(), 0)) == null) candidates.add(o);
    }
    String couponProblem = null;
    String code = coupon == null ? "" : coupon.trim().toUpperCase(Locale.ROOT);
    if (!code.isEmpty()) {
      Offer found = settings.offers().stream().filter(o -> code.equals(o.code())).findFirst().orElse(null);
      if (found == null) couponProblem = "This code is not valid.";
      else {
        couponProblem = offerProblem(found, product.name(), city, at, uses.getOrDefault(found.id(), 0));
        if (couponProblem == null) candidates.add(found);
      }
    }
    Offer best = null;
    int bestDiscount = 0;
    for (Offer o : candidates) {
      int d = discountFor(o, list);
      if (d > bestDiscount || (d == bestDiscount && d > 0 && o.code() != null)) {
        best = o;
        bestDiscount = d;
      }
    }
    if (!code.isEmpty() && couponProblem == null && (best == null || !code.equals(best.code()))) {
      couponProblem = best != null && bestDiscount > 0 ? "A better offer already applies." : "This code gives no discount on this price.";
    }
    AppliedOffer applied = best != null && bestDiscount > 0 ? new AppliedOffer(best.id(), best.label(), best.code()) : null;
    return new Quote(product.name(), city.trim(), list, bestDiscount, list - bestDiscount, applied, couponProblem, null);
  }

  /** The quote as the API returns it (the monolith's shape). */
  public static Map<String, Object> view(Quote q) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("product", q.product());
    m.put("city", q.city());
    m.put("listPriceInr", q.listPriceInr());
    m.put("discountInr", q.discountInr());
    m.put("priceInr", q.priceInr());
    m.put("offer", q.offer() == null ? null : AuditFields.of("id", q.offer().id(), "label", q.offer().label(), "code", q.offer().code()));
    m.put("couponProblem", q.couponProblem());
    return m;
  }

  /** A small map that keeps nulls and order. */
  static final class AuditFields {
    static Map<String, Object> of(Object... kv) {
      Map<String, Object> m = new LinkedHashMap<>();
      for (int i = 0; i + 1 < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
      return m;
    }
  }
}
