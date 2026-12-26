import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import {
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { formatDuration } from '../utils/format.ts'
import { EASE_OUT_FAST } from '../utils/motionPresets.ts'

interface MiniSeekBarProps {
  currentTime: number
  duration: number
  bufferedPercent?: number
  disabled: boolean
  onSeek: (seconds: number) => void
}

function clampRatio(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function MiniSeekBar({
  currentTime,
  duration,
  bufferedPercent = 0,
  disabled,
  onSeek,
}: MiniSeekBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const [hoverRatio, setHoverRatio] = useState<number | null>(null)
  const [dragRatio, setDragRatio] = useState<number | null>(null)

  const isDragging = dragRatio !== null
  const isInteractive = !disabled && duration > 0

  const playbackRatio = isInteractive ? clampRatio(currentTime / duration) : 0
  const displayedRatio = dragRatio ?? playbackRatio
  const previewRatio = dragRatio ?? hoverRatio
  const showHandle = isInteractive && (hoverRatio !== null || isDragging)

  const ratioFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) {
      return 0
    }
    return clampRatio((clientX - rect.left) / rect.width)
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (!isInteractive) {
      return
    }
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const ratio = ratioFromClientX(event.clientX)
    setDragRatio(ratio)
    setHoverRatio(ratio)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isInteractive) {
      return
    }
    const ratio = ratioFromClientX(event.clientX)
    setHoverRatio(ratio)
    if (isDragging) {
      event.stopPropagation()
      setDragRatio(ratio)
    }
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (!isDragging) {
      return
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const ratio = ratioFromClientX(event.clientX)
    setDragRatio(null)
    onSeek(ratio * duration)
  }

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setDragRatio(null)
  }

  const handlePointerLeave = () => {
    if (!isDragging) {
      setHoverRatio(null)
    }
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    event.stopPropagation()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isInteractive) {
      return
    }
    const step = 5
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      onSeek(Math.min(duration, currentTime + step))
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      onSeek(Math.max(0, currentTime - step))
    } else if (event.key === 'Home') {
      event.preventDefault()
      event.stopPropagation()
      onSeek(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      event.stopPropagation()
      onSeek(duration)
    }
  }

  const previewTime = previewRatio !== null ? previewRatio * duration : 0
  const previewLeftPct = previewRatio !== null ? Math.min(94, Math.max(6, previewRatio * 100)) : 0

  return (
    <div
      ref={trackRef}
      className={[
        'player-seek',
        isInteractive ? 'is-interactive' : '',
        showHandle ? 'is-active' : '',
        isDragging ? 'is-dragging' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      role="slider"
      tabIndex={isInteractive ? 0 : -1}
      aria-label="Seek"
      aria-disabled={!isInteractive}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(displayedRatio * duration)}
      aria-valuetext={`${formatDuration(displayedRatio * duration)} of ${formatDuration(duration)}`}
      data-player-control
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div className="player-seek__rail">
        <div
          className="player-seek__buffered"
          style={{ transform: `scaleX(${clampRatio(bufferedPercent / 100)})` }}
        />
        <div
          className="player-seek__fill"
          style={{ transform: `scaleX(${displayedRatio})` }}
        />
      </div>

      <span
        className="player-seek__handle"
        style={{ left: `${displayedRatio * 100}%` }}
        aria-hidden="true"
      />

      <AnimatePresence>
        {showHandle && previewRatio !== null ? (
          <m.span
            key="seek-preview"
            className="player-seek__preview num"
            style={{ left: `${previewLeftPct}%` }}
            initial={{ opacity: 0, y: 4, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.94 }}
            transition={EASE_OUT_FAST}
            aria-hidden="true"
          >
            {formatDuration(previewTime)}
          </m.span>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
