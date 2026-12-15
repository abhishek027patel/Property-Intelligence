package com.pi.property.domain;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** missingDocuments (packages/domain/src/documents.ts), checked against packages/domain/test/vectors/documents.json. */
public final class DocumentRules {
  private DocumentRules() {}

  /** The fields the rule reads. */
  public record Doc(String type, String status, boolean stored) {}

  public static List<ExpectedDocuments.Expected> missing(List<Doc> docs) {
    Set<String> usable = docs.stream().filter(d -> d.stored() && !"EXPIRED".equals(d.status()) && !"INCOMPLETE".equals(d.status()))
        .map(Doc::type).collect(Collectors.toSet());
    return ExpectedDocuments.FOR_RESALE.stream().filter(e -> !usable.contains(e.type())).toList();
  }
}
