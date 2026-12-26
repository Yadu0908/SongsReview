import {
  AnimatePresence,
  useAnimationFrame,
  useMotionValue,
  useReducedMotion,
} from 'motion/react'
import * as m from 'motion/react-m'
import { useRef, type CSSProperties } from 'react'
import { useDocumentVisible } from '../hooks/useDocumentVisible.ts'
import type { CoverGlow } from '../utils/coverArt.ts'
import { EASE_CROSSFADE } from '../utils/motionPresets.ts'

interface LiveGradientProps {
  glow: CoverGlow | null
}

/**
 * Single app-wide ambient background rendered behind frosted glass surfaces.
 * Accumulates elapsed drift phase only while visible so blobs pause in place
 * with zero snap when the tab is hidden or reduced motion is enabled.
 */
export function LiveGradient({ glow }: LiveGradientProps) {
  const isVisible = useDocumentVisible()
  const prefersReduced = useReducedMotion()
  const shouldDrift = isVisible && !prefersReduced
  const phaseRef = useRef(0)

  const ax = useMotionValue('0%')
  const ay = useMotionValue('0%')
  const aScale = useMotionValue(1)
  const bx = useMotionValue('0%')
  const by = useMotionValue('0%')
  const bScale = useMotionValue(1)
  const cx = useMotionValue('0%')
  const cy = useMotionValue('0%')
  const cScale = useMotionValue(1)
  const dx = useMotionValue('0%')
  const dy = useMotionValue('0%')
  const dScale = useMotionValue(1)

  useAnimationFrame((_time, delta) => {
    if (!shouldDrift) {
      return
    }
    const dt = Math.min(delta, 64) / 1000
    phaseRef.current += dt
    const t = phaseRef.current
    const tau = Math.PI * 2

    const pa = (t / 24) * tau
    ax.set(`${(Math.sin(pa) * 11).toFixed(2)}%`)
    ay.set(`${(Math.sin(pa + 1.1) * 8).toFixed(2)}%`)
    aScale.set(1 + Math.sin(pa * 1.2) * 0.09)

    const pb = (t / 28) * tau
    bx.set(`${(Math.sin(pb + 2.3) * 10).toFixed(2)}%`)
    by.set(`${(Math.cos(pb + 0.6) * 9).toFixed(2)}%`)
    bScale.set(1 + Math.cos(pb * 1.1) * 0.1)

    const pc = (t / 32) * tau
    cx.set(`${(Math.cos(pc + 1.7) * 9).toFixed(2)}%`)
    cy.set(`${(Math.sin(pc + 3.0) * 9).toFixed(2)}%`)
    cScale.set(1 + Math.sin(pc) * 0.08)

    const pd = (t / 36) * tau
    dx.set(`${(Math.sin(pd + 4.1) * 9).toFixed(2)}%`)
    dy.set(`${(Math.cos(pd + 2.0) * 10).toFixed(2)}%`)
    dScale.set(1 + Math.cos(pd * 1.15) * 0.09)
  })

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
          transition={EASE_CROSSFADE}
        >
          <m.span
            className="live-gradient__blob live-gradient__blob--a"
            style={{ x: ax, y: ay, scale: aScale }}
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--b"
            style={{ x: bx, y: by, scale: bScale }}
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--c"
            style={{ x: cx, y: cy, scale: cScale }}
          />
          <m.span
            className="live-gradient__blob live-gradient__blob--d"
            style={{ x: dx, y: dy, scale: dScale }}
          />
        </m.div>
      </AnimatePresence>
    </div>
  )
}
