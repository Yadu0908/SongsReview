import type { Transition } from 'motion/react'

/** Shared async loader so domMax (layoutId + drag + gestures) splits into its own chunk. */
export const loadMotionFeatures = () =>
  import('./motionFeatures.ts').then((mod) => mod.default)

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.85,
}

export const SPRING_GENTLE: Transition = {
  type: 'spring',
  stiffness: 300,
  damping: 30,
  mass: 0.9,
}

export const EASE_OUT_FAST: Transition = {
  duration: 0.18,
  ease: [0.16, 1, 0.3, 1],
}

export const EASE_OUT_MED: Transition = {
  duration: 0.24,
  ease: [0.16, 1, 0.3, 1],
}

export const COVER_LAYOUT_TRANSITION: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 32,
  mass: 0.9,
}
