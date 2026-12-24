/**
 * A spoken message, made ready for the same rules as a typed one. Speech comes without full stops, with numbers as words
 * and with "um". Nothing is guessed here: the words stay the customer's own, and they read them before sending.
 */

/** Some phones report everything said so far again with every pause: then the longer one replaces the shorter. */
export function joinHeard(parts: readonly string[]): string {
  const out: string[] = [];
  for (const part of parts) {
    const text = part.split(/\s+/).filter(Boolean).join(" "), last = out.at(-1);
    if (!text) continue;
    if (last !== undefined && (text === last || text.toLowerCase().startsWith(`${last.toLowerCase()} `))) out[out.length - 1] = text;
    else out.push(text);
  }
  return out.join(" ");
}

const COUNT: Record<string, number> = { one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, tree: 3, four: 4, for: 4, five: 5 };
const VERB = /^(add|make|remove|put|move|replace|delete|rotate|hang)$/i;
/** Words before a verb that keep it in the same request: "I want you to make", "don't move", "and add". */
const HOLDS = /^(to|and|then|also|please|just|now|don'?t|not|never|can|could|will|would|should|let'?s|i|we|you|or|but|that|no)$/i;

export function tidySpoken(text: string): string {
  const said = text
    .replace(/\b(?:um+|uh+|erm+|hmm+)\b[,.]?/gi, " ")
    .replace(/\bb[. ]?h[. ]?k\b\.?(?=\s|,|$)/gi, "BHK")
    .replace(/\b(one|won|two|to|too|three|tree|four|for|five)(?=[ -]BHK\b)/gi, (w) => String(COUNT[w.toLowerCase()]))
    .replace(/\b(\d)[ -]BHK\b/g, "$1BHK")
    .replace(/(\d) ?(?:millimet(?:re|er)s?|mils?)\b/gi, "$1 mm")
    .replace(/(\d) ?centimet(?:re|er)s?\b/gi, "$1 cm")
    .replace(/(\d),(?=\d{3}\b)/g, "$1");
  const out: string[] = [];
  for (const word of said.split(/\s+/).filter(Boolean)) {
    const last = out.at(-1);
    // "make the sofa green add a rug": a new request starts at the second verb.
    if (last !== undefined && VERB.test(word) && !HOLDS.test(last) && !/[.,;!?]$/.test(last)) {
      out[out.length - 1] = `${last}.`;
      out.push(word[0]!.toUpperCase() + word.slice(1));
    } else out.push(word);
  }
  const line = out.join(" ").replace(/ ([.,;!?])/g, "$1");
  return line ? line[0]!.toUpperCase() + line.slice(1) : "";
}

/** What was already in the box, then what was said. */
export function withSpoken(before: string, heard: readonly string[], max: number): string {
  const said = tidySpoken(joinHeard(heard)), kept = before.trimEnd();
  if (!said) return before.slice(0, max);
  const link = !kept ? "" : /[.,;:!?]$/.test(kept) ? " " : ". ";
  return `${kept}${link}${said}`.slice(0, max);
}
