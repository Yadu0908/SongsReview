import {
  useAnimationFrame,
  useInView,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useVelocity,
  type MotionValue,
} from 'motion/react'
import * as m from 'motion/react-m'
import { useRef } from 'react'
import { useDocumentVisible } from '../hooks/useDocumentVisible.ts'

interface MarqueeProps {
  text: string
  wrapClassName: string
  trackClassName: string
  itemClassName: string
  trackInnerClassName: string
  /** Base speed in percent-of-track-pair per second (e.g. 2.2 ~= 22s per loop). */
  baseSpeedPct?: number
  /** When true, gently accelerates marquee speed based on vertical scroll velocity. */
  reactToScroll?: boolean
  repeatCount?: number
}

interface MarqueeContentProps {
  text: string
  trackClassName: string
  itemClassName: string
  trackInnerClassName: string
  baseSpeedPct: number
  shouldRun: boolean
  repeatCount: number
  velocity?: MotionValue<number>
}

function MarqueeContent({
  text,
  trackClassName,
  itemClassName,
  trackInnerClassName,
  baseSpeedPct,
  shouldRun,
  repeatCount,
  velocity,
}: MarqueeContentProps) {
  const xPctRef = useRef(0)
  const xTransform = useMotionValue('0%')

  useAnimationFrame((_time, delta) => {
    if (!shouldRun) {
      return
    }
    const dt = Math.min(delta, 64) / 1000
    const boost = velocity ? Math.min(Math.abs(velocity.get()) / 240, 6) : 0
    let next = xPctRef.current - (baseSpeedPct + boost) * dt
    if (next <= -50) {
      next += 50
    }
    xPctRef.current = next
    xTransform.set(`${next}%`)
  })

  const items = Array.from({ length: repeatCount }, (_, i) => i)

  return (
    <m.div className={trackClassName} style={{ x: xTransform }}>
      <div className={trackInnerClassName}>
        {items.map((idx) => (
          <span key={`a-${idx}`} className={itemClassName}>
            {text}
          </span>
        ))}
      </div>
      <div className={trackInnerClassName}>
        {items.map((idx) => (
          <span key={`b-${idx}`} className={itemClassName}>
            {text}
          </span>
        ))}
      </div>
    </m.div>
  )
}

function ScrollReactiveContent(props: Omit<MarqueeContentProps, 'velocity'>) {
  const { scrollY } = useScroll()
  const scrollVelocity = useVelocity(scrollY)
  const smoothVelocity = useSpring(scrollVelocity, {
    stiffness: 180,
    damping: 32,
    mass: 0.5,
  })
  return <MarqueeContent {...props} velocity={smoothVelocity} />
}

/**
 * Pure Motion marquee running on GPU transform (x in %) with zero React re-renders per frame.
 * Pauses in place when off screen, when the tab is hidden, or when reduced motion is enabled.
 */
export function Marquee({
  text,
  wrapClassName,
  trackClassName,
  itemClassName,
  trackInnerClassName,
  baseSpeedPct = 2.2,
  reactToScroll = false,
  repeatCount = 8,
}: MarqueeProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const isInView = useInView(wrapRef, { amount: 'some' })
  const isVisible = useDocumentVisible()
  const prefersReduced = useReducedMotion()
  const shouldRun = isInView && isVisible && !prefersReduced

  const shared = {
    text,
    trackClassName,
    itemClassName,
    trackInnerClassName,
    baseSpeedPct,
    shouldRun,
    repeatCount,
  }

  return (
    <div ref={wrapRef} className={wrapClassName} aria-hidden="true">
      {reactToScroll ? <ScrollReactiveContent {...shared} /> : <MarqueeContent {...shared} />}
    </div>
  )
}
