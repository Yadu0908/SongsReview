import { AnimatePresence, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import type { CSSProperties } from 'react'
import { useDocumentVisible } from '../hooks/useDocumentVisible.ts'
import type { CoverGlow } from '../utils/coverArt.ts'

interface LiveGradientProps {
  glow: CoverGlow | null
}

/**
 * Single app-wide ambient background rendered behind all frosted glass surfaces.
 * Uses 4 oversized soft blurred circular blobs drifting on transform only,
 * pausing automatically when the tab is hidden or reduced motion is preferred.
 */
export function LiveGradient({ glow }: LiveGradientProps) {
  const isVisible = useDocumentVisible()
  const prefersReduced = useReducedMotion()
  const shouldDrift = isVisible && !prefersReduced

  const layerKey = glow ? `${glow.primary}-${glow.secondary}` : 'default'
  const paletteVars = glow
    ? ({
        '--lg-a': glow.primary,
        '--lg-b': glow.secondary,
        '--lg-c': glow.soft,
        '--lg-d': glow.primary,
      } as CSSProperties)
    : undefined

  return (
    <div className="live-gradient" aria-hidden="true">
      <AnimatePresence mode="sync" initial={false}>
        <m.div
          key={layerKey}
          className="live-gradient__layer"
          style={paletteVars}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        >
          <m.span
            className="live-gradient__blob live-gradient__blob--a"
            animate={
              shouldDrift
                ? {
                    x: ['0%', '14%', '-6%', '0%'],
                    y: ['0%', '10%', '-5%', '0%'],
                    scale: [1, 1.12, 0.95, 1],
                  }
                : { x: '0%', y: '0%', scale: 1 }
            }
            transition={
              shouldDrift
                ? { duration: 24, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.3 }
            }
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--b"
            animate={
              shouldDrift
                ? {
                    x: ['0%', '-12%', '8%', '0%'],
                    y: ['0%', '-8%', '10%', '0%'],
                    scale: [1, 0.92, 1.14, 1],
                  }
                : { x: '0%', y: '0%', scale: 1 }
            }
            transition={
              shouldDrift
                ? { duration: 28, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.3 }
            }
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--c"
            animate={
              shouldDrift
                ? {
                    x: ['0%', '9%', '-11%', '0%'],
                    y: ['0%', '-12%', '6%', '0%'],
                    scale: [1, 1.08, 0.92, 1],
                  }
                : { x: '0%', y: '0%', scale: 1 }
            }
            transition={
              shouldDrift
                ? { duration: 32, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.3 }
            }
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--d"
            animate={
              shouldDrift
                ? {
                    x: ['0%', '-8%', '10%', '0%'],
                    y: ['0%', '12%', '-8%', '0%'],
                    scale: [1, 1.15, 0.94, 1],
                  }
                : { x: '0%', y: '0%', scale: 1 }
            }
            transition={
              shouldDrift
                ? { duration: 36, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.3 }
            }
          />
        </m.div>
      </AnimatePresence>
    </div>
  )
}
