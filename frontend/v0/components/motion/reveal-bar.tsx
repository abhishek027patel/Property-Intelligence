'use client'

import { motion } from 'framer-motion'
import type { CSSProperties } from 'react'
import { easeOutExpo, viewportOnce } from './variants'

type RevealBarProps = { delay?: number; style?: CSSProperties; className?: string }

export function RevealBar({ delay = 0, style, className }: RevealBarProps) {
  return (
    <motion.span
      className={className}
      style={{ transformOrigin: 'left center', ...style }}
      initial={{ scaleX: 0 }}
      whileInView={{ scaleX: 1 }}
      viewport={viewportOnce}
      transition={{ duration: 0.9, delay, ease: easeOutExpo }}
    />
  )
}
