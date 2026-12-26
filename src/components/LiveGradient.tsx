import { AnimatePresence, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import type { CSSProperties } from 'react'
import { useDocumentVisible } from '../hooks/useDocumentVisible.ts'
import type { CoverGlow } from '../utils/coverArt.ts'

export type LiveGradientVariant = 'app' | 'hero' | 'player'

interface LiveGradientProps {
  glow: CoverGlow | null
  variant: LiveGradientVariant
}

export function LiveGradient({ glow, variant }: LiveGradientProps) {
  const isVisible = useDocumentVisible()
  const prefersReduced = useReducedMotion()
  const shouldDrift = isVisible && !prefersReduced

  const layerKey = glow ? `${glow.primary}-${glow.secondary}` : 'default'
  const paletteVars = glow
    ? ({
        '--lg-a': glow.primary,
        '--lg-b': glow.secondary,
        '--lg-c': glow.soft,
      } as CSSProperties)
    : undefined

  return (
    <div
      className={`live-gradient live-gradient--${variant}`}
      aria-hidden="true"
    >
      <AnimatePresence mode="sync" initial={false}>
        <m.div
          key={layerKey}
          className="live-gradient__layer"
          style={paletteVars}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
        >
          <m.span
            className="live-gradient__blob live-gradient__blob--a"
            animate={
              shouldDrift
                ? {
                    x: ['0%', '9%', '-5%', '0%'],
                    y: ['0%', '7%', '-4%', '0%'],
                    scale: [1, 1.12, 0.96, 1],
                  }
                : { x: '0%', y: '0%', scale: 1 }
            }
            transition={
              shouldDrift
                ? { duration: 18, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.25 }
            }
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--b"
            animate={
              shouldDrift
                ? {
                    x: ['0%', '-10%', '6%', '0%'],
                    y: ['0%', '-6%', '8%', '0%'],
                    scale: [1, 0.94, 1.14, 1],
                  }
                : { x: '0%', y: '0%', scale: 1 }
            }
            transition={
              shouldDrift
                ? { duration: 22, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.25 }
            }
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--c"
            animate={
              shouldDrift
                ? {
                    x: ['0%', '6%', '-8%', '0%'],
                    y: ['0%', '-9%', '5%', '0%'],
                    scale: [1, 1.1, 0.95, 1],
                  }
                : { x: '0%', y: '0%', scale: 1 }
            }
            transition={
              shouldDrift
                ? { duration: 26, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.25 }
            }
          />
        </m.div>
      </AnimatePresence>
    </div>
  )
}
