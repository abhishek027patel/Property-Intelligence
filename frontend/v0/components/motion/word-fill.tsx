import type { CSSProperties } from 'react'

export interface WordFillLine {
  text: string
  /** Rendered in the muted <span> used by the section headings. */
  muted?: boolean
}

type Vars = CSSProperties & Record<`--${string}`, number>

/**
 * Heading whose words light up in reading order as it crosses the screen (app/motion.css).
 * CSS only: without scroll-driven animation support, or with reduced motion, it is a plain heading.
 */
export function WordFill({ lines }: { lines: WordFillLine[] }) {
  const total = lines.reduce((sum, line) => sum + line.text.split(' ').length, 0)
  let index = 0

  return (
    <h2 className="pi-word-fill" style={{ '--n': total } as Vars}>
      {lines.map((line, lineIndex) => {
        const words = line.text.split(' ').map((word, wordIndex, all) => (
          <span key={wordIndex} className="pi-word" style={{ '--i': index++ } as Vars}>
            {word}
            {wordIndex < all.length - 1 ? ' ' : ''}
          </span>
        ))
        return (
          <span key={lineIndex}>
            {lineIndex > 0 && <br />}
            {line.muted ? <span className="pi-muted">{words}</span> : words}
          </span>
        )
      })}
    </h2>
  )
}
