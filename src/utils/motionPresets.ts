import type { Transition } from 'motion/react'

/** Shared async loader so domMax (layoutId + drag + gestures) splits into its own chunk. */
export const loadMotionFeatures = () =>
  import('./motionFeatures.ts').then((mod) => mod.default)

export const DUR_MICRO = 0.14
export const DUR_FAST = 0.18
export const DUR_SHORT = 0.22
export const DUR_MED = 0.24
export const DUR_CROSSFADE = 0.72
export const STAGGER_STEP = 0.04

export const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1]
export const EASE_CROSSFADE_CURVE: [number, number, number, number] = [0.22, 1, 0.36, 1]

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.85,
}

export const SPRING_LAYOUT: Transition = {
  type: 'spring',
  stiffness: 360,
  damping: 36,
  mass: 0.85,
}

export const SPRING_GENTLE: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 34,
  mass: 0.9,
}

export const EASE_OUT_MICRO: Transition = {
  duration: DUR_MICRO,
  ease: EASE_OUT,
}

export const EASE_OUT_FAST: Transition = {
  duration: DUR_FAST,
  ease: EASE_OUT,
}

export const EASE_OUT_SHORT: Transition = {
  duration: DUR_SHORT,
  ease: EASE_OUT,
}

export const EASE_OUT_MED: Transition = {
  duration: DUR_MED,
  ease: EASE_OUT,
}

export const EASE_CROSSFADE: Transition = {
  duration: DUR_CROSSFADE,
  ease: EASE_CROSSFADE_CURVE,
}

export const COVER_LAYOUT_TRANSITION: Transition = SPRING_LAYOUT

/**
 * Use amount: 'some' so tall sections on short phones (360x640) always reveal
 * and never remain stuck at opacity: 0.
 */
export const VIEWPORT_ONCE = {
  once: true,
  amount: 'some' as const,
}
