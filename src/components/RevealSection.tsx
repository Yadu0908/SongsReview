import * as m from 'motion/react-m'
import type { ReactNode } from 'react'
import { EASE_OUT_MED, VIEWPORT_ONCE } from '../utils/motionPresets.ts'

interface RevealSectionProps {
  children: ReactNode
  className?: string
  delay?: number
  offsetY?: number
}

/**
 * Reveals content once when scrolled into view (opacity + slight rise).
 * Never replays on scroll back and uses amount: 'some' so tall mobile sections never stay hidden.
 */
export function RevealSection({
  children,
  className,
  delay = 0,
  offsetY = 16,
}: RevealSectionProps) {
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: offsetY }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={VIEWPORT_ONCE}
      transition={{ ...EASE_OUT_MED, delay }}
    >
      {children}
    </m.div>
  )
}
