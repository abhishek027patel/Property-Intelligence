'use client'

import { useReducedMotion } from 'framer-motion'
import { useEffect, useState } from 'react'

type StreamingTextProps = { text: string; wordsPerTick?: number; tickMs?: number }

export function StreamingText({ text, wordsPerTick = 2, tickMs = 45 }: StreamingTextProps) {
  const words = text.split(' ')
  const reduceMotion = useReducedMotion()
  const [wordCount, setWordCount] = useState(0)
  const complete = reduceMotion || wordCount >= words.length

  useEffect(() => {
    if (complete) return
    const timer = window.setInterval(() => {
      setWordCount((count) => Math.min(count + wordsPerTick, words.length))
    }, tickMs)
    return () => window.clearInterval(timer)
  }, [complete, words.length, wordsPerTick, tickMs])

  if (complete) return <span>{text}</span>

  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{words.slice(0, wordCount).join(' ')}</span>
      <span aria-hidden="true" className="stream-caret" />
    </>
  )
}
