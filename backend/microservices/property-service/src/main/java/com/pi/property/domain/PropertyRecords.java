package com.pi.property.domain;

import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Search, duplicate detection and merge rules for staff (packages/domain/src/property-records.ts). Checked against
 * packages/domain/test/vectors/records.json.
 */
public final class PropertyRecords {
  private PropertyRecords() {}

  private static final Set<String> STOP = Set.of("flat", "no", "the", "near", "opp", "road", "rd", "street", "st");

  /** The fields the rules read. */
  public record View(String id, String title, String location, String source, String createdBy, String createdAt, String mergedInto) {
    public static View of(Property p) {
      return new View(p.getId(), p.getTitle(), p.getLocation(), p.getSource(), p.getCreatedBy(), p.getCreatedAt().toString(), p.getMergedInto());
    }
  }

  public record Candidate(String id, double score) {}

  static Set<String> normalise(String s) {
    String cleaned = s.toLowerCase().replaceAll("https?://(www\\.)?", "").replaceAll("[^a-z0-9]+", " ");
    return Arrays.stream(cleaned.split(" ")).filter(t -> t.length() > 1 && !STOP.contains(t)).collect(Collectors.toCollection(LinkedHashSet::new));
  }

  /** Token overlap (Jaccard) of the normalised text; 1 = same words. */
  public static double similarity(String a, String b) {
    Set<String> x = normalise(a);
    Set<String> y = normalise(b);
    if (x.isEmpty() || y.isEmpty()) return 0;
    long both = x.stream().filter(y::contains).count();
    return (double) both / (x.size() + y.size() - both);
  }

  /** Likely duplicates: same city and similar address or listing text, not already merged, best first. */
  public static List<Candidate> duplicateCandidates(View target, List<View> all) {
    return all.stream()
        .filter(p -> !p.id().equals(target.id()) && p.mergedInto() == null && p.location().equalsIgnoreCase(target.location()))
        .map(p -> new Candidate(p.id(), Math.round(similarity(target.source(), p.source()) * 100) / 100.0))
        .filter(c -> c.score() >= 0.6)
        .sorted(Comparator.comparingDouble(Candidate::score).reversed())
        .toList();
  }

  /** Merging moves jobs, documents and cases to the kept record, and only within one customer's records. */
  public static String mergeProblem(View from, View into) {
    if (from.id().equals(into.id())) return "Choose two different properties.";
    if (from.mergedInto() != null || into.mergedInto() != null) return "One of these was already merged.";
    if (!from.createdBy().equals(into.createdBy())) {
      return "These belong to different customers. Link them in notes instead; merging would share one customer's records with another.";
    }
    return null;
  }

  public static List<View> search(List<View> all, String q, Map<String, String> customerNames) {
    List<String> words = Arrays.stream(q.toLowerCase().split("\\s+")).filter(w -> !w.isEmpty()).toList();
    if (words.isEmpty()) return all;
    return all.stream().filter(p -> {
      String hay = (p.id() + " " + p.title() + " " + p.location() + " " + p.source() + " " + customerNames.getOrDefault(p.createdBy(), "")).toLowerCase();
      return words.stream().allMatch(hay::contains);
    }).toList();
  }
}
