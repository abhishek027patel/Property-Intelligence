import type { DesignRequestResult } from "@pi/domain/design-requests";

/** The part of a reply about what was not done: questions, reasons, and the words that were not understood. */
export function replyNotes(r: DesignRequestResult): string {
  const missed = r.notUnderstood.map((t) => `“${t}”`);
  return [...r.notes, ...(missed.length ? [`I could not do this yet: ${missed.join(", ")}.`] : [])].join("\n");
}
