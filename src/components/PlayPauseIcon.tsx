import { Pause, Play } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'

interface PlayPauseIconProps {
  isPlaying: boolean
  size?: number
}

export function PlayPauseIcon({ isPlaying, size = 18 }: PlayPauseIconProps) {
  return (
    <span
      className="play-morph"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={isPlaying ? 'pause' : 'play'}
          className="play-morph__icon"
          initial={{ opacity: 0, scale: 0.55, rotate: isPlaying ? -35 : 35 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          exit={{ opacity: 0, scale: 0.55, rotate: isPlaying ? 35 : -35 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        >
          {isPlaying ? (
            <Pause size={size} fill="currentColor" />
          ) : (
            <Play size={size} fill="currentColor" />
          )}
        </m.span>
      </AnimatePresence>
    </span>
  )
}
