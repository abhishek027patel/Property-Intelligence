'use client'

import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion'
import { useState, type ReactNode } from 'react'

type BeforeAfterSliderProps = {
  before: ReactNode
  after: ReactNode
  label: string
  initialPosition?: number
  min?: number
  max?: number
}

export function BeforeAfterSlider({ before, after, label, initialPosition = 52, min = 8, max = 92 }: BeforeAfterSliderProps) {
  const [position, setPosition] = useState(initialPosition)
  const target = useMotionValue(initialPosition)
  const smoothed = useSpring(target, { stiffness: 220, damping: 30, mass: 0.7 })
  const reduceMotion = useReducedMotion()
  const percent = useTransform(reduceMotion ? target : smoothed, (value) => `${value}%`)

  function handleChange(value: number) {
    setPosition(value)
    target.set(value)
  }

  return (
    <div className="renovation-visual">
      <motion.div className="renovation-before" style={{ width: percent }}>
        {before}
      </motion.div>
      {after}
      <input aria-label={label} type="range" min={min} max={max} value={position} onChange={(event) => handleChange(Number(event.target.value))} />
      <motion.div className="renovation-divider" style={{ left: percent }} aria-hidden="true">
        <span>↔</span>
      </motion.div>
    </div>
  )
}
