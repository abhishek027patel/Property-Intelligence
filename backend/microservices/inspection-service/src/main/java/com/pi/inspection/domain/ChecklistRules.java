package com.pi.inspection.domain;

import com.pi.inspection.domain.Checklist.Status;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Checklist versioning rules (packages/domain/src/checklists.ts): drafted, submitted, approved by a second person, then
 * published; approval retires the family's previous published version. Checked against
 * packages/domain/test/vectors/checklists.json.
 */
public final class ChecklistRules {
  private static final Pattern ITEM_ID = Pattern.compile("^[A-Z]{3}-\\d{2}$");

  private ChecklistRules() {}

  public sealed interface Result permits Ok, Fail {}

  public record Ok(Checklist value, List<Checklist> retired) implements Result {}

  public record Fail(String reason) implements Result {}

  public static List<String> itemsProblems(List<Checklist.Item> items) {
    List<String> problems = new ArrayList<>();
    if (items.isEmpty()) problems.add("Add at least one item.");
    Set<String> ids = new HashSet<>();
    for (Checklist.Item i : items) {
      String id = i.id() == null ? "" : i.id();
      if (!ITEM_ID.matcher(id).matches()) problems.add((id.isEmpty() ? "(no id)" : id) + ": use an id like STR-01.");
      if (!ids.add(id)) problems.add(id + ": id used twice.");
      if (blank(i.label()) || i.label().trim().length() < 3) problems.add(id + ": add a label.");
      if (blank(i.guidance()) || i.guidance().trim().length() < 10) problems.add(id + ": add guidance for the inspector.");
      Checklist.Taxonomy t = i.taxonomy();
      if (t != null && (blank(t.evidenceRequirement()) || blank(t.recommendedAction()))) {
        problems.add(id + ": taxonomy needs an evidence requirement and a recommended action.");
      }
    }
    return problems;
  }

  public static Result editDraft(Checklist v, String title, List<Checklist.Item> items, String changeNote) {
    if (v.status() != Status.DRAFT) return new Fail("Only drafts can be edited. Start a new version to change a published checklist.");
    return new Ok(v.edited(title, items, changeNote), List.of());
  }

  public static Result submitForReview(Checklist v, String at) {
    if (v.status() != Status.DRAFT) return new Fail("Only drafts can be submitted.");
    List<String> problems = itemsProblems(v.items());
    if (!problems.isEmpty()) return new Fail(problems.get(0));
    if (v.changeNote() == null || v.changeNote().trim().length() < 5) return new Fail("Describe what changed in this version.");
    return new Ok(v.with(Status.IN_REVIEW, at, v.approvedBy(), v.publishedAt()), List.of());
  }

  public static Result returnToDraft(Checklist v) {
    if (v.status() != Status.IN_REVIEW) return new Fail("Only versions in review can be returned.");
    return new Ok(v.with(Status.DRAFT, null, v.approvedBy(), v.publishedAt()), List.of());
  }

  /** The author cannot approve their own version. */
  public static Result approveAndPublish(Checklist v, String approver, String at, List<Checklist> all) {
    if (v.status() != Status.IN_REVIEW) return new Fail("Only versions in review can be approved.");
    if (approver.equals(v.author())) return new Fail("A second person must approve (the author cannot approve their own version).");
    List<Checklist> retired = all.stream().filter(x -> x.family().equals(v.family()) && x.status() == Status.PUBLISHED)
        .map(x -> x.with(Status.RETIRED, x.submittedAt(), x.approvedBy(), x.publishedAt())).toList();
    return new Ok(v.with(Status.PUBLISHED, v.submittedAt(), approver, at), retired);
  }

  public static Checklist newDraftFrom(Checklist base, String author, List<Checklist> all) {
    int next = all.stream().filter(x -> x.family().equals(base.family())).mapToInt(Checklist::version).max().orElse(base.version()) + 1;
    return new Checklist(base.family() + "-V" + next, base.family(), next, base.title(), Status.DRAFT, base.items(), author, null, null, null, "");
  }

  public static Optional<Checklist> publishedVersion(List<Checklist> all, String family) {
    return all.stream().filter(x -> x.family().equals(family) && x.status() == Status.PUBLISHED).findFirst();
  }

  private static boolean blank(String s) {
    return s == null || s.trim().isEmpty();
  }
}
