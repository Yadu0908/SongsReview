import * as m from 'motion/react-m'
import { EASE_OUT_MICRO, SPRING_SNAPPY } from '../utils/motionPresets.ts'

interface MenuMorphIconProps {
  open: boolean
}

export function MenuMorphIcon({ open }: MenuMorphIconProps) {
  return (
    <span className="menu-morph" aria-hidden="true">
      <m.span
        className="menu-morph__line"
        animate={open ? { y: 5.75, rotate: 45 } : { y: 0, rotate: 0 }}
        transition={SPRING_SNAPPY}
      />
      <m.span
        className="menu-morph__line"
        animate={open ? { opacity: 0, scaleX: 0.4 } : { opacity: 1, scaleX: 1 }}
        transition={EASE_OUT_MICRO}
      />
      <m.span
        className="menu-morph__line"
        animate={open ? { y: -5.75, rotate: -45 } : { y: 0, rotate: 0 }}
        transition={SPRING_SNAPPY}
      />
    </span>
  )
}
