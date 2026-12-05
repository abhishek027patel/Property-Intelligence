'use client'

import { motion } from 'framer-motion'

export function PropertyScan() {
  return (
    <motion.span
      aria-hidden="true"
      className="property-scan"
      initial={{ y: '-100%', opacity: 0 }}
      animate={{ y: ['-100%', '0%'], opacity: [0, 1, 0] }}
      transition={{ duration: 1.6, delay: 0.25, ease: 'easeInOut' }}
    />
  )
}
