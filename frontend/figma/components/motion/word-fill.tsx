import type { CSSProperties } from "react";

export interface WordFillLine {
  text: string;
  /** Rendered in <b>, like the muted second line of the approved headings. */
  muted?: boolean;
}

type Vars = CSSProperties & Record<`--${string}`, number>;

/**
 * A heading whose words light up in reading order as it scrolls through the screen.
 * The words stay real text in one heading; without scroll-driven animation support,
 * or with reduced motion, it is a plain heading.
 */
export default function WordFill({ lines, id }: { lines: WordFillLine[]; id?: string }) {
  const total = lines.reduce((sum, line) => sum + line.text.split(" ").length, 0);
  let index = 0;

  return (
    <h2 id={id} className="word-fill" style={{ "--n": total } as Vars}>
      {lines.map((line, lineIndex) => {
        const words = line.text.split(" ").map((word, wordIndex, all) => (
          <span key={wordIndex} className="word-fill__word" style={{ "--i": index++ } as Vars}>
            {word}
            {wordIndex < all.length - 1 ? " " : ""}
          </span>
        ));
        return (
          <span key={lineIndex}>
            {lineIndex > 0 && <br />}
            {line.muted ? <b>{words}</b> : words}
          </span>
        );
      })}
    </h2>
  );
}
