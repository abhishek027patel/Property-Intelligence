'use client'

import { animate, useInView, useReducedMotion } from 'framer-motion'
import { useEffect, useRef } from 'react'
import { easeOutExpo } from './variants'

type CountUpProps = { to: number; duration?: number }

export function CountUp({ to, duration = 1.2 }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.6 })
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const node = ref.current
    if (!node || !inView || reduceMotion) return

    node.textContent = '0'
    const controls = animate(0, to, {
      duration,
      ease: easeOutExpo,
      onUpdate: (latest) => {
        node.textContent = Math.round(latest).toString()
      },
    })
    return () => controls.stop()
  }, [inView, reduceMotion, to, duration])

  // Its own class: page rules such as ".passport-metrics span" style labels, not the number inside a figure.
  return <span ref={ref} className="count-up">{to}</span>
}
