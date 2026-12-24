/** Customers and properties for staff (SSOT 140.4): search and duplicate detection. */

export type PropertyRecordView = { id: string; title: string; location: string; source: string; createdBy: string; createdAt: string; mergedInto?: string | null };

const DUPLICATE_THRESHOLD = 0.6;

function normalise(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/https?:\/\/(www\.)?/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1 && !["flat", "no", "the", "near", "opp", "road", "rd", "street", "st"].includes(t));
}

/** Token overlap (Jaccard) of the normalised source text; 1 = same words. */
export function similarity(a: string, b: string): number {
  const x = new Set(normalise(a));
  const y = new Set(normalise(b));
  if (x.size === 0 || y.size === 0) return 0;
  let both = 0;
  x.forEach((t) => y.has(t) && both++);
  return both / (x.size + y.size - both);
}

/**
 * What a database search needs to find every possible duplicate of this text: with a likeness of `threshold` or more, at
 * least that share of its words is in the other text. The likeness itself is then worked out by duplicateCandidates().
 */
export function duplicateSearch(source: string, threshold = DUPLICATE_THRESHOLD): { words: string[]; atLeast: number } {
  const words = [...new Set(normalise(source))].slice(0, 60);
  return { words, atLeast: Math.max(1, Math.ceil(words.length * threshold - 1e-9)) };
}

/** Likely duplicates of a property: same city and similar address or listing text. */
export function duplicateCandidates(target: PropertyRecordView, all: PropertyRecordView[], threshold = DUPLICATE_THRESHOLD): { id: string; score: number }[] {
  return all
    .filter((p) => p.id !== target.id && !p.mergedInto && p.location.toLowerCase() === target.location.toLowerCase())
    .map((p) => ({ id: p.id, score: Math.round(similarity(target.source, p.source) * 100) / 100 }))
    .filter((c) => c.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

/** Merging moves jobs and documents to the kept record. Only within one customer's records (never across customers). */
export function mergeProblem(from: PropertyRecordView, into: PropertyRecordView): string | null {
  if (from.id === into.id) return "Choose two different properties.";
  if (from.mergedInto || into.mergedInto) return "One of these was already merged.";
  if (from.createdBy !== into.createdBy) return "These belong to different customers. Link them in notes instead; merging would share one customer's records with another.";
  return null;
}

/** The rules of the staff search, for a list in memory. The API runs the same rules in the database (store.search). */
export function searchProperties(all: PropertyRecordView[], q: string, customerNames: Record<string, string> = {}): PropertyRecordView[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return all;
  return all.filter((p) => {
    const hay = `${p.id} ${p.title} ${p.location} ${p.source} ${customerNames[p.createdBy] ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
