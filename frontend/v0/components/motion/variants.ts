import type { Variants } from 'framer-motion'

export const easeOutExpo: [number, number, number, number] = [0.22, 1, 0.36, 1]

export const viewportOnce = { once: true, amount: 0.25 }

export const groupReveal: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07, delayChildren: 0.04 } },
}

export const itemReveal: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: easeOutExpo } },
}
