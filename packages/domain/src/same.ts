/**
 * Whether two values say the same, whatever the order of their fields. PostgreSQL gives stored JSON back with its fields in
 * its own order, so comparing `JSON.stringify` of something stored with something just sent sees a change where there is none.
 * A field that is undefined counts as missing, as in JSON.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameData(x, b[i]));
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => sameData(x[k], y[k]));
}
