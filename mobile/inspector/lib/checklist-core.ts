import type { ChecklistItem } from "@pi/domain/inspection";

export type ChecklistSection = { category: ChecklistItem["category"]; items: ChecklistItem[] };

/** Checklist items grouped by system, in the checklist's own order. */
export function sections(items: ChecklistItem[]): ChecklistSection[] {
  const out: ChecklistSection[] = [];
  for (const item of items) {
    const last = out.find((s) => s.category === item.category);
    if (last) last.items.push(item);
    else out.push({ category: item.category, items: [item] });
  }
  return out;
}
