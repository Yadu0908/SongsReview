import { Loader2, Pause, Play } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { EASE_OUT_FAST } from '../utils/motionPresets.ts'

interface PlayPauseIconProps {
  isPlaying: boolean
  isLoading?: boolean
  size?: number
}

export function PlayPauseIcon({
  isPlaying,
  isLoading = false,
  size = 18,
}: PlayPauseIconProps) {
  const iconKey = isLoading ? 'loading' : isPlaying ? 'pause' : 'play'

  return (
    <span
      className="play-morph"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={iconKey}
          className="play-morph__icon"
          initial={{ opacity: 0, scale: 0.55, rotate: isPlaying ? -35 : 35 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          exit={{ opacity: 0, scale: 0.55, rotate: isPlaying ? 35 : -35 }}
          transition={EASE_OUT_FAST}
        >
          {isLoading ? (
            <Loader2 size={size} className="srw-spin-icon" />
          ) : isPlaying ? (
            <Pause size={size} fill="currentColor" />
          ) : (
            <Play size={size} fill="currentColor" />
          )}
        </m.span>
      </AnimatePresence>
    </span>
  )
}
