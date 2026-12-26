import { useAnimationFrame, useInView, useMotionValue, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { useRef, type ReactNode } from 'react'
import { useDocumentVisible } from '../hooks/useDocumentVisible.ts'

interface SpinningVinylProps {
  spinning: boolean
  className: string
  /** Degrees per second (~112.5 deg/s = 3.2s per rotation). */
  degPerSec?: number
  children: ReactNode
}

/**
 * Pure Motion vinyl rotation retaining its exact angle when paused, off screen, or tab-hidden.
 */
export function SpinningVinyl({
  spinning,
  className,
  degPerSec = 112.5,
  children,
}: SpinningVinylProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const isInView = useInView(ref, { amount: 'some' })
  const isVisible = useDocumentVisible()
  const prefersReduced = useReducedMotion()
  const shouldSpin = spinning && isInView && isVisible && !prefersReduced
  const rotate = useMotionValue(0)

  useAnimationFrame((_time, delta) => {
    if (!shouldSpin) {
      return
    }
    const dt = Math.min(delta, 64) / 1000
    rotate.set((rotate.get() + degPerSec * dt) % 360)
  })

  return (
    <m.div ref={ref} className={className} style={{ rotate }} aria-hidden="true">
      {children}
    </m.div>
  )
}
